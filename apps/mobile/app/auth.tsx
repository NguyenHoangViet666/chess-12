import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

export default function AuthScreen() {
  const { api } = useMobileClient()
  const router = useRouter()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setErr(null)
    setBusy(true)
    try {
      if (mode === 'login') {
        await api.login(identifier.trim(), password)
      } else {
        await api.register(username.trim(), email.trim(), password)
      }
      router.replace('/')
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.tabRow}>
        <Pressable style={[styles.tabBtn, mode === 'login' && styles.tabActive]} onPress={() => setMode('login')}>
          <Text style={styles.btnText}>Sign In</Text>
        </Pressable>
        <Pressable style={[styles.tabBtn, mode === 'register' && styles.tabActive]} onPress={() => setMode('register')}>
          <Text style={styles.btnText}>Register</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        {err && <Text style={styles.error}>{err}</Text>}
        {mode === 'login' ? (
          <TextInput
            style={styles.input}
            placeholder="Email or Username"
            placeholderTextColor="#7a8494"
            autoCapitalize="none"
            value={identifier}
            onChangeText={setIdentifier}
          />
        ) : (
          <>
            <TextInput
              style={styles.input}
              placeholder="Username"
              placeholderTextColor="#7a8494"
              autoCapitalize="none"
              value={username}
              onChangeText={setUsername}
            />
            <TextInput
              style={styles.input}
              placeholder="Email"
              placeholderTextColor="#7a8494"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
          </>
        )}
        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#7a8494"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => void submit()}>
          <Text style={styles.btnText}>{busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  tabRow: { flexDirection: 'row', gap: 10 },
  tabBtn: { flex: 1, minHeight: 42, borderRadius: 8, backgroundColor: '#1f232b', alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: '#4e9f76' },
  card: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 12, padding: 16, gap: 12 },
  input: { minHeight: 46, backgroundColor: '#121418', borderWidth: 1, borderColor: '#3c434d', borderRadius: 8, paddingHorizontal: 12, color: '#edeae1' },
  primaryBtn: { minHeight: 48, borderRadius: 8, backgroundColor: '#4e9f76', alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  error: { color: '#eb7070', fontSize: 13.5 },
})
