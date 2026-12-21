import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { login } from '../src/session';

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    try { await login({ email: email.trim(), password }); router.replace('/mobile'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to log in.'); }
    finally { setBusy(false); }
  }

  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><View style={styles.wrap}><Text style={styles.logo}>iPrime</Text><Text style={styles.sub}>PRIME EXCELERATE</Text><Text style={styles.title}>Welcome back.</Text><Text style={styles.copy}>Sign in to continue your learning path.</Text><TextInput accessibilityLabel="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Email address" placeholderTextColor="#8792AA" style={styles.input} /><TextInput accessibilityLabel="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="Password" placeholderTextColor="#8792AA" style={styles.input} /><Text style={styles.error}>{error}</Text><Pressable disabled={busy} onPress={submit} style={styles.button}><Text style={styles.buttonText}>{busy ? 'Signing in...' : 'Sign in'}</Text></Pressable><Pressable onPress={() => router.replace('/mobile')} style={styles.later}><Text style={styles.laterText}>Continue in demo mode</Text></Pressable></View></SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#F7F9FD' }, wrap: { flex: 1, padding: 26, justifyContent: 'center' }, logo: { color: '#0B1F4B', fontSize: 31, fontWeight: '800' }, sub: { color: '#68738F', fontSize: 9, fontWeight: '800', letterSpacing: 1.2, marginTop: 2 }, title: { color: '#0B1F4B', fontSize: 29, fontWeight: '800', marginTop: 52 }, copy: { color: '#68738F', fontSize: 15, marginTop: 8, marginBottom: 24 }, input: { height: 52, borderWidth: 1, borderColor: '#E1E6F0', borderRadius: 13, backgroundColor: '#fff', paddingHorizontal: 15, color: '#1B2640', marginTop: 11 }, error: { color: '#B33636', minHeight: 20, fontSize: 12, marginTop: 9 }, button: { height: 50, borderRadius: 13, backgroundColor: '#1F5FE0', alignItems: 'center', justifyContent: 'center', marginTop: 8 }, buttonText: { color: '#fff', fontWeight: '800' }, later: { alignItems: 'center', padding: 18 }, laterText: { color: '#1F5FE0', fontWeight: '800' } });
