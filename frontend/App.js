import React, { useState, useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppState, Platform, View, Text, Button, ActivityIndicator } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { supabase, configurationError } from './supabaseClient';
import { C } from './theme';
import * as SplashScreen from 'expo-splash-screen';
import { loadSession } from './lib/startup';

import AuthScreen from './screens/AuthScreen';
import ReviewScreen from './screens/ReviewScreen';
import MainTabs from './navigation/MainTabs';

const Stack = createNativeStackNavigator();

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  const [startupError, setStartupError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (configurationError) return;
    let active = true;
    setLoading(true);
    setStartupError('');
    let sessionReady = false;
    const updateRefresh = state => {
      if (sessionReady && state === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    };
    const appStateListener = Platform.OS !== 'web' ? AppState.addEventListener('change', updateRefresh) : null;

    loadSession(supabase.auth).then(session => {
      if (!active) return;
      sessionReady = true;
      setSession(session);
      setLoading(false);
      if (Platform.OS !== 'web') updateRefresh(AppState.currentState);
    }).catch(error => {
      if (!active) return;
      sessionReady = false;
      supabase.auth.stopAutoRefresh();
      setStartupError(error.message);
      setLoading(false);
    });

    // keep session state in sync with Supabase auth events
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      appStateListener?.remove();
      if (Platform.OS !== 'web') supabase.auth.stopAutoRefresh();
    };
  }, [attempt]);

  // wait for session check before rendering anything
  if (configurationError || startupError) return (
    <View onLayout={() => SplashScreen.hide()} style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: C.bg }}>
      <Text style={{ color: C.text, marginBottom: 16 }}>{configurationError || startupError}</Text>
      {!configurationError && <Button title="Retry" onPress={() => setAttempt(value => value + 1)} />}
    </View>
  );
  if (loading) return <View onLayout={() => SplashScreen.hide()} style={{ flex: 1, justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator color={C.gold} /><Text style={{ color: C.sub, textAlign: 'center', marginTop: 12 }}>Connecting to your account…</Text></View>;

  return (
    <SafeAreaProvider>
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {session ? (
          <>
            {/* maintabs is the bottom bar */}
            <Stack.Screen name="Main" component={MainTabs} />
            {/* review is on top of that */}
            <Stack.Screen
              name="Review"
              component={ReviewScreen}
              options={{
                headerShown: true,
                title: 'Review Receipt',
                headerStyle: { backgroundColor: C.surface },
                headerTintColor: C.text,
                headerTitleStyle: { fontWeight: '600', color: C.text },
                headerShadowVisible: false,
              }}
            />
          </>
        ) : (
          <Stack.Screen name="Auth" component={AuthScreen} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
    </SafeAreaProvider>
  );
}
