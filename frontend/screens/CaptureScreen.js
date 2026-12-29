import { SafeAreaView } from 'react-native-safe-area-context';
import React, { useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { C, F, R } from '../theme';
import { supabase } from '../supabaseClient';

// backend url, but i need to deploy it next
const BACKEND_URL = process.env.EXPO_PUBLIC_API_URL;

export default function CaptureScreen({ navigation }) {
  const [loading, setLoading] = useState(false);

  const scanning = useRef(false);

  // scan the receipt
  const handleScanReceipt = async () => {
    if (scanning.current) return;
    scanning.current = true;
    setLoading(true);
    let timer;
    try {
      if (!BACKEND_URL) throw new Error('Set EXPO_PUBLIC_API_URL and restart Expo before scanning.');
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') throw new Error('Allow photo library access to scan receipts.');
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (asset.fileSize > 10 * 1024 * 1024) throw new Error('Choose an image smaller than 10 MB.');
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!session) throw new Error('Please sign in again.');
      const formData = new FormData();
      formData.append('file', { uri: asset.uri, name: asset.fileName || 'receipt.jpg',
        type: asset.mimeType || 'image/jpeg' });
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 180000);
      const response = await fetch(`${BACKEND_URL.replace(/\/$/, '')}/api/parse-receipt`, {
        method: 'POST', body: formData, signal: controller.signal,
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Scan failed (${response.status}).`);
      if (!data.store_name || !Array.isArray(data.items) || !data.items.length) {
        throw new Error('No receipt items found. Try a clearer photo.');
      }
      if (data.currency && data.currency !== 'USD') throw new Error('Spendle currently supports USD receipts only.');
      navigation.navigate('Review', { receiptData: data });
    } catch (err) {
      Alert.alert('Scanning failed', err.name === 'AbortError'
        ? 'Scanning timed out. Please try again.' : err.message);
    } finally {
      clearTimeout(timer);
      scanning.current = false;
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={s.container}>
      <View style={s.content}>

        {/* page title */}
        <Text style={s.pageTitle}>Scan</Text>
        <Text style={s.pageSubtitle}>Pick a receipt photo to extract and review</Text>

        {/* icon well — double-bezel */}
        <View style={s.iconShell}>
          <View style={s.iconInner}>
            <Ionicons name="receipt-outline" size={52} color={C.gold} />
          </View>
        </View>

        {/* primary action */}
        <TouchableOpacity
          style={s.primaryBtn}
          onPress={handleScanReceipt}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <View style={s.loadingRow}>
              <ActivityIndicator color={C.goldText} size="small" />
              <Text style={s.primaryBtnText}>Scanning receipt...</Text>
            </View>
          ) : (
            <View style={s.loadingRow}>
              <Ionicons name="image-outline" size={18} color={C.goldText} />
              <Text style={s.primaryBtnText}>Pick receipt photo</Text>
            </View>
          )}
        </TouchableOpacity>

      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 28,
  },

  pageTitle: {
    fontSize: 34,
    fontWeight: '700',
    color: C.text,
    letterSpacing: -1,
  },
  pageSubtitle: {
    fontSize: F.sm,
    color: C.sub,
    marginTop: 6,
    marginBottom: 48,
  },

  // double-bezel icon
  iconShell: {
    alignSelf: 'center',
    backgroundColor: C.surface,
    borderRadius: R.xl,
    borderWidth: 1,
    borderColor: C.border,
    padding: 3,
    marginBottom: 32,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  iconInner: {
    backgroundColor: C.goldDim,
    borderRadius: R.xl - 3,
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },

  primaryBtn: {
    backgroundColor: C.gold,
    borderRadius: R.md,
    paddingVertical: 18,
    alignItems: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryBtnText: {
    color: C.goldText,
    fontSize: F.base,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
