import { useAuthStore, usePreferencesStore, type BoardThemeId, type VfxTier } from '@chess12/ui-core'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

const BOARD_THEMES: BoardThemeId[] = ['slate', 'walnut', 'obsidian', 'jade']
const VFX_TIERS: VfxTier[] = ['full', 'reduced', 'minimal']

export default function SettingsScreen() {
  const { api } = useMobileClient()
  const user = useAuthStore(s => s.user)
  const boardTheme = usePreferencesStore(s => s.boardTheme)
  const vfxTier = usePreferencesStore(s => s.vfxTier)
  const setBoardTheme = usePreferencesStore(s => s.setBoardTheme)
  const setVfxTier = usePreferencesStore(s => s.setVfxTier)

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  async function upgrade() {
    try {
      await api.upgradeGuest(username, email, password)
      setStatus('Account upgraded cleanly!')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Upgrade failed')
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Board Theme</Text>
        <View style={styles.row}>
          {BOARD_THEMES.map(bt => (
            <Pressable key={bt} style={[styles.chip, boardTheme === bt && styles.chipActive]} onPress={() => setBoardTheme(bt)}>
              <Text style={styles.chipText}>{bt}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.title}>Fire VFX Tier</Text>
        <View style={styles.row}>
          {VFX_TIERS.map(vt => (
            <Pressable key={vt} style={[styles.chip, vfxTier === vt && styles.chipActive]} onPress={() => setVfxTier(vt)}>
              <Text style={styles.chipText}>{vt}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {user?.accountType === 'guest' && (
        <View style={styles.card}>
          <Text style={styles.title}>Upgrade Guest Account</Text>
          {status && <Text style={styles.status}>{status}</Text>}
          <TextInput style={styles.input} placeholder="Username" placeholderTextColor="#6b7280" value={username} onChangeText={setUsername} />
          <TextInput style={styles.input} placeholder="Email" placeholderTextColor="#6b7280" value={email} onChangeText={setEmail} />
          <TextInput style={styles.input} placeholder="Password (min 10 chars)" placeholderTextColor="#6b7280" secureTextEntry value={password} onChangeText={setPassword} />
          <Pressable style={styles.primaryBtn} onPress={() => void upgrade()}>
            <Text style={styles.chipText}>Save Account & Keep Elo</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16 },
  card: { backgroundColor: '#171b22', borderRadius: 14, padding: 16, gap: 12 },
  title: { color: '#f8fafc', fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#242b37', justifyContent: 'center' },
  chipActive: { backgroundColor: '#2563eb' },
  chipText: { color: '#f8fafc', fontSize: 13.5, fontWeight: '600' },
  input: { minHeight: 44, backgroundColor: '#12151c', borderRadius: 9, borderWidth: 1, borderColor: '#2e3646', paddingHorizontal: 12, color: '#f8fafc' },
  primaryBtn: { minHeight: 46, borderRadius: 10, backgroundColor: '#3b82f6', alignItems: 'center', justifyContent: 'center' },
  status: { color: '#fcd34d', fontSize: 13 },
})
