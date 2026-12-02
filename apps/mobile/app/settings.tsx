import { useAuthStore, usePreferencesStore, type BoardThemeId, type VfxTier } from '@chess12/ui-core'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

const BOARD_THEMES: BoardThemeId[] = ['slate', 'walnut', 'obsidian', 'jade']
const VFX_TIERS: VfxTier[] = ['full', 'reduced', 'minimal']

export default function SettingsScreen() {
  const { api, adapter } = useMobileClient()
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const boardTheme = usePreferencesStore(s => s.boardTheme)
  const vfxTier = usePreferencesStore(s => s.vfxTier)
  const soundEnabled = usePreferencesStore(s => s.soundEnabled)
  const premoveEnabled = usePreferencesStore(s => s.premoveEnabled)
  const setBoardTheme = usePreferencesStore(s => s.setBoardTheme)
  const setVfxTier = usePreferencesStore(s => s.setVfxTier)
  const setSoundEnabled = usePreferencesStore(s => s.setSoundEnabled)
  const setPremoveEnabled = usePreferencesStore(s => s.setPremoveEnabled)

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

  function confirmDeleteAccount() {
    Alert.alert(
      'Delete Account?',
      'This permanently anonymizes your profile and signs you out.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void api.deleteAccount().then(() => router.replace('/'))
          },
        },
      ],
    )
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Board Theme</Text>
        <View style={styles.row}>
          {BOARD_THEMES.map(bt => (
            <Pressable
              key={bt}
              style={[styles.chip, boardTheme === bt && styles.chipActive]}
              onPress={() => {
                setBoardTheme(bt)
                void adapter.setPref('boardTheme', bt)
              }}
            >
              <Text style={styles.chipText}>{bt}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.title}>Fire VFX Tier</Text>
        <View style={styles.row}>
          {VFX_TIERS.map(vt => (
            <Pressable
              key={vt}
              style={[styles.chip, vfxTier === vt && styles.chipActive]}
              onPress={() => {
                setVfxTier(vt)
                void adapter.setPref('vfxTier', vt)
              }}
            >
              <Text style={styles.chipText}>{vt}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.chipText}>Sound Effects</Text>
          <Switch
            value={soundEnabled}
            onValueChange={val => {
              setSoundEnabled(val)
              void adapter.setPref('soundEnabled', String(val))
            }}
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.chipText}>Enable Premoves</Text>
          <Switch
            value={premoveEnabled}
            onValueChange={val => {
              setPremoveEnabled(val)
              void adapter.setPref('premoveEnabled', String(val))
            }}
          />
        </View>
      </View>

      {user?.accountType === 'guest' && (
        <View style={styles.card}>
          <Text style={styles.title}>Upgrade Guest Account</Text>
          {status && <Text style={styles.status}>{status}</Text>}
          <TextInput style={styles.input} placeholder="Username" placeholderTextColor="#7a8494" value={username} onChangeText={setUsername} />
          <TextInput style={styles.input} placeholder="Email" placeholderTextColor="#7a8494" value={email} onChangeText={setEmail} />
          <TextInput style={styles.input} placeholder="Password (min 10 chars)" placeholderTextColor="#7a8494" secureTextEntry value={password} onChangeText={setPassword} />
          <Pressable style={styles.primaryBtn} onPress={() => void upgrade()}>
            <Text style={styles.chipText}>Save Account & Keep Elo</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.title}>Session & Account</Text>
        <View style={styles.row}>
          <Pressable style={styles.chip} onPress={() => void api.logout().then(() => router.replace('/auth'))}>
            <Text style={styles.chipText}>Sign Out</Text>
          </Pressable>
          {user && (
            <Pressable style={[styles.chip, styles.dangerBtn]} onPress={confirmDeleteAccount}>
              <Text style={styles.chipText}>Delete Account</Text>
            </Pressable>
          )}
        </View>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16 },
  card: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 12, padding: 16, gap: 12 },
  title: { color: '#edeae1', fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#252a33', justifyContent: 'center' },
  chipActive: { backgroundColor: '#4e9f76' },
  dangerBtn: { backgroundColor: '#991b1b' },
  chipText: { color: '#edeae1', fontSize: 13.5, fontWeight: '600' },
  input: { minHeight: 44, backgroundColor: '#121418', borderRadius: 8, borderWidth: 1, borderColor: '#3c434d', paddingHorizontal: 12, color: '#edeae1' },
  primaryBtn: { minHeight: 46, borderRadius: 8, backgroundColor: '#4e9f76', alignItems: 'center', justifyContent: 'center' },
  status: { color: '#d99a2b', fontSize: 13 },
})
