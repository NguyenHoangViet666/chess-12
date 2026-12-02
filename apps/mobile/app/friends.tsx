import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useMobileClient } from '../src/context/MobileClientContext.js'

type FriendsOverview = Awaited<ReturnType<ReturnType<typeof useMobileClient>['api']['listFriends']>>
type Invites = Awaited<ReturnType<ReturnType<typeof useMobileClient>['api']['listInvitations']>>['invitations']

export default function FriendsScreen() {
  const { api, socket } = useMobileClient()
  const router = useRouter()

  const [overview, setOverview] = useState<FriendsOverview>({ friends: [], incoming: [], outgoing: [] })
  const [invites, setInvites] = useState<Invites>([])
  const [targetUsername, setTargetUsername] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      await api.ensureGuestSession()
      const [fr, inv] = await Promise.all([api.listFriends(), api.listInvitations()])
      setOverview(fr)
      setInvites(inv.invitations)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to load social list')
    }
  }, [api])

  useEffect(() => {
    void refresh()
    return socket.onSocialEvent(() => {
      void refresh()
    })
  }, [refresh, socket])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {notice && <Text style={styles.notice}>{notice}</Text>}

      <View style={styles.card}>
        <Text style={styles.title}>Add Friend</Text>
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            placeholder="Exact username..."
            placeholderTextColor="#7a8494"
            autoCapitalize="none"
            value={targetUsername}
            onChangeText={setTargetUsername}
          />
          <Pressable
            style={styles.primaryBtn}
            onPress={() => {
              const clean = targetUsername.trim()
              if (!clean) return
              void api.sendFriendRequest(clean)
                .then(r => {
                  setTargetUsername('')
                  setNotice(`Request ${r.status}`)
                  return refresh()
                })
                .catch(e => setNotice(e instanceof Error ? e.message : 'Failed'))
            }}
          >
            <Text style={styles.btnText}>Send</Text>
          </Pressable>
        </View>
      </View>

      {invites.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.title}>Room Invitations</Text>
          {invites.map(inv => (
            <View key={inv.id} style={styles.itemRow}>
              <Text style={styles.sub}>{inv.inviterDisplayName} → {inv.roomCode} ({inv.preset})</Text>
              <View style={styles.row}>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    void api.respondRoomInvite(inv.id, true).then(res => {
                      if (res.matchId) router.push(`/match/${res.matchId}`)
                      else if (res.roomCode) router.push(`/join/${res.roomCode}`)
                    })
                  }}
                >
                  <Text style={styles.btnText}>Join</Text>
                </Pressable>
                <Pressable style={styles.secondaryBtn} onPress={() => void api.respondRoomInvite(inv.id, false).then(() => refresh())}>
                  <Text style={styles.btnText}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {overview.incoming.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.title}>Incoming Requests</Text>
          {overview.incoming.map(req => (
            <View key={req.friendshipId} style={styles.itemRow}>
              <Text style={styles.sub}>{req.displayName} (@{req.username})</Text>
              <View style={styles.row}>
                <Pressable style={styles.primaryBtn} onPress={() => void api.respondFriendRequest(req.friendshipId, true).then(() => refresh())}>
                  <Text style={styles.btnText}>Accept</Text>
                </Pressable>
                <Pressable style={styles.secondaryBtn} onPress={() => void api.respondFriendRequest(req.friendshipId, false).then(() => refresh())}>
                  <Text style={styles.btnText}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.title}>Friends ({overview.friends.length})</Text>
        {overview.friends.length === 0 ? (
          <Text style={styles.sub}>No accepted friends yet.</Text>
        ) : (
          overview.friends.map(fr => (
            <View key={fr.userId} style={styles.itemRow}>
              <Text style={styles.sub}>{fr.displayName} · {fr.elo} Elo</Text>
              <Pressable style={styles.dangerBtn} onPress={() => void api.removeFriend(fr.userId).then(() => refresh())}>
                <Text style={styles.btnText}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  notice: { color: '#79c29c', fontSize: 13.5 },
  card: { backgroundColor: '#191c22', borderWidth: 1, borderColor: '#2d323b', borderRadius: 12, padding: 14, gap: 10 },
  title: { color: '#edeae1', fontSize: 15.5, fontWeight: '700' },
  sub: { color: '#8d939e', fontSize: 13.5, flex: 1 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 4 },
  input: { flex: 1, minHeight: 42, backgroundColor: '#121418', borderWidth: 1, borderColor: '#3c434d', borderRadius: 8, paddingHorizontal: 12, color: '#edeae1' },
  primaryBtn: { minHeight: 38, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#4e9f76', justifyContent: 'center' },
  secondaryBtn: { minHeight: 38, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#252a33', justifyContent: 'center' },
  dangerBtn: { minHeight: 36, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#991b1b', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
})
