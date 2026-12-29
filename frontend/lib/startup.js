async function loadSession(auth, timeoutMs = 15000) {
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => auth.getSession()),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          'Could not connect to your account. Check your internet connection and the Supabase Project URL in your environment settings, then retry.'
        )), timeoutMs);
      }),
    ]);
    if (result.error) throw result.error;
    return result.data.session;
  } finally {
    clearTimeout(timer);
  }
}
module.exports = { loadSession };
