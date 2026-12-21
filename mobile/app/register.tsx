import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { API_URL } from '../src/api';

export default function RegisterScreen() {
  const router = useRouter();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const update = (key: keyof typeof form, value: string) => setForm({ ...form, [key]: value });
  async function submit() {
    setError(''); if (!form.firstName || !form.lastName || !form.email || !form.password) { setError('Complete the required fields.'); return; }
    setBusy(true); try { const response = await fetch(`${API_URL}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, role: 'student', country: 'Nigeria' }) }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.error || 'Unable to create your account.'); router.replace('/login'); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create your account.'); } finally { setBusy(false); }
  }
  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><View style={styles.wrap}><Pressable onPress={() => router.back()}><Text style={styles.back}>← Back</Text></Pressable><Text style={styles.logo}>Create your iPrime account</Text><Text style={styles.copy}>Your account lets you access protected exams, save progress and use your learning profile across devices.</Text>{([['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email address'], ['phone', 'Phone number'], ['password', 'Password']] as const).map(([key, label]) => <TextInput key={key} accessibilityLabel={label} value={form[key]} onChangeText={(value) => update(key, value)} secureTextEntry={key === 'password'} autoCapitalize={key === 'email' ? 'none' : 'words'} keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'} placeholder={label} placeholderTextColor="#8A949E" style={styles.input} />)}<Text style={styles.error}>{error}</Text><Pressable disabled={busy} onPress={submit} style={styles.button}><Text style={styles.buttonText}>{busy ? 'Creating account…' : 'Create account'}</Text></Pressable></View></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#FFF8F1' }, wrap: { flex: 1, padding: 24 }, back: { color: '#D85B35', fontWeight: '800', marginBottom: 42 }, logo: { color: '#123B5D', fontSize: 30, fontWeight: '900' }, copy: { color: '#65717C', lineHeight: 22, marginTop: 10, marginBottom: 18 }, input: { height: 52, borderWidth: 1, borderColor: '#CAD3DB', borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 15, color: '#123B5D', marginTop: 10 }, error: { color: '#B42318', minHeight: 20, marginTop: 9, fontSize: 12 }, button: { height: 54, borderRadius: 15, backgroundColor: '#D85B35', alignItems: 'center', justifyContent: 'center', marginTop: 8 }, buttonText: { color: '#fff', fontWeight: '900' } });
