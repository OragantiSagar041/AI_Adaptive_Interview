import { ConnectionState, Room, RoomEvent, Track, VideoQuality } from 'livekit-client'
import { API_BASE_URL } from '../apiConfig'
import { resolveLiveKitConnection } from './livekitUrl'

/**
 * Subscribe a viewer (admin grid card, admin focus modal, or spectator page)
 * to a candidate's isolated LiveKit room (`room_name = canonical link_id`).
 *
 * Returns a disconnect/cleanup function.
 */
export function connectLiveKitViewer({
  linkId,
  authToken,
  role = 'admin', // 'admin' | 'spectator'
  tier = 'high',  // 'low' (grid camera-only 180p/360p) | 'high' (540p camera or screen + audio)
  preferredView = 'camera', // 'camera' | 'screen' for high-tier active-view subscription
  onStatusChange,
  onTracksChange,
  onTelemetry,
  onSpectatorCountChange,
  onNetworkIssueChange,
}) {
  let disposed = false
  let room = null
  let reconnectTimer = null
  let attempt = 0
  let activeView = preferredView === 'screen' ? 'screen' : 'camera'
  const textDecoder = new TextDecoder()

  const isLowTier = tier === 'low'

  const safeStatus = (next) => {
    if (!disposed && onStatusChange) onStatusChange(next)
  }

  const hasPublishedScreenTrack = (activeRoom) => {
    if (!activeRoom) return false
    let found = false
    activeRoom.remoteParticipants.forEach((participant) => {
      const id = String(participant.identity || '')
      if (id.startsWith('admin_') || id.startsWith('spectator_')) return
      participant.trackPublications.forEach((pub) => {
        if (
          pub.kind === Track.Kind.Video &&
          (pub.source === Track.Source.ScreenShare || pub.trackName === 'screen') &&
          !pub.isMuted
        ) {
          found = true
        }
      })
    })
    return found
  }

  const collectMediaAndEmit = (activeRoom) => {
    if (disposed || !activeRoom) return

    let cameraVideoTrack = null
    let screenVideoTrack = null
    const audioTracks = []
    let candidatePresent = false
    let hasScreenPublished = false
    let hasCameraPublished = false
    let spectators = 0

    activeRoom.remoteParticipants.forEach((participant) => {
      const id = String(participant.identity || '')
      if (id.startsWith('spectator_')) {
        spectators += 1
        return
      }
      if (id.startsWith('admin_')) {
        return
      }
      candidatePresent = true

      participant.trackPublications.forEach((pub) => {
        if (pub.kind === Track.Kind.Video && !pub.isMuted) {
          if (pub.source === Track.Source.ScreenShare || pub.trackName === 'screen') {
            hasScreenPublished = true
          } else {
            hasCameraPublished = true
          }
        }

        const mediaTrack = pub.track?.mediaStreamTrack
        if (!mediaTrack || mediaTrack.readyState !== 'live') return

        if (pub.kind === Track.Kind.Video) {
          if (pub.source === Track.Source.ScreenShare || pub.trackName === 'screen') {
            screenVideoTrack = mediaTrack
          } else if (!cameraVideoTrack) {
            cameraVideoTrack = mediaTrack
          } else if (!screenVideoTrack) {
            screenVideoTrack = mediaTrack
          }
        } else if (pub.kind === Track.Kind.Audio && !isLowTier) {
          audioTracks.push(mediaTrack)
        }
      })
    })

    if (onSpectatorCountChange) {
      onSpectatorCountChange(spectators)
    }

    const hasCam = Boolean(cameraVideoTrack || hasCameraPublished)
    const hasScreen = Boolean(screenVideoTrack || hasScreenPublished)
    const allTracks = [
      ...(cameraVideoTrack ? [cameraVideoTrack] : []),
      ...(screenVideoTrack ? [screenVideoTrack] : []),
      ...audioTracks,
    ]
    const combinedStream = allTracks.length > 0 ? new MediaStream(allTracks) : null
    const cameraStream = cameraVideoTrack
      ? new MediaStream([cameraVideoTrack, ...audioTracks])
      : screenVideoTrack
        ? new MediaStream([screenVideoTrack, ...audioTracks])
        : null
    const screenStream = screenVideoTrack
      ? new MediaStream([screenVideoTrack, ...audioTracks])
      : null

    if (onTracksChange) {
      onTracksChange({
        stream: combinedStream,
        cameraStream,
        screenStream,
        hasCamera: hasCam,
        hasScreen,
        candidatePresent,
      })
    }

    if (cameraVideoTrack || screenVideoTrack) {
      safeStatus('streaming')
      if (onNetworkIssueChange) onNetworkIssueChange(false)
    } else if (candidatePresent) {
      safeStatus('waiting_tracks')
    }
  }

  const applyPublicationPolicy = (publication, participant, activeRoom = room) => {
    if (!publication) return
    const id = String(participant?.identity || '')
    // Never subscribe to other admins/spectators
    if (id.startsWith('admin_') || id.startsWith('spectator_')) {
      try {
        publication.setSubscribed(false)
      } catch (_) {}
      return
    }

    const isCamera =
      publication.kind === Track.Kind.Video &&
      publication.source !== Track.Source.ScreenShare &&
      publication.trackName !== 'screen'
    const isScreen =
      publication.kind === Track.Kind.Video &&
      (publication.source === Track.Source.ScreenShare || publication.trackName === 'screen')
    const isAudio = publication.kind === Track.Kind.Audio

    if (isLowTier) {
      // Grid view: camera video ONLY at LOW quality (180p/360p)
      if (isCamera) {
        try {
          publication.setSubscribed(true)
          publication.setVideoQuality(VideoQuality.LOW)
        } catch (_) {}
      } else {
        try {
          publication.setSubscribed(false)
        } catch (_) {}
      }
      return
    }

    // Focus / Spectator view: keep audio active and only subscribe to the active video stream
    // so Dynacast automatically pauses the hidden stream's candidate uplink.
    const wantScreen = activeView === 'screen' && hasPublishedScreenTrack(activeRoom)
    if (isAudio) {
      try {
        publication.setSubscribed(true)
      } catch (_) {}
    } else if (isCamera) {
      try {
        publication.setSubscribed(!wantScreen)
        if (!wantScreen) {
          publication.setVideoQuality(VideoQuality.HIGH)
        }
      } catch (_) {}
    } else if (isScreen) {
      try {
        publication.setSubscribed(wantScreen)
        if (wantScreen) {
          publication.setVideoQuality(VideoQuality.HIGH)
        }
      } catch (_) {}
    }
  }

  const syncAllSubscriptions = (activeRoom) => {
    if (!activeRoom) return
    activeRoom.remoteParticipants.forEach((participant) => {
      participant.trackPublications.forEach((publication) => {
        applyPublicationPolicy(publication, participant, activeRoom)
      })
    })
    collectMediaAndEmit(activeRoom)
  }

  const connect = async () => {
    if (disposed || !linkId || !authToken) return
    safeStatus('connecting')

    try {
      const base = (API_BASE_URL || '').replace(/\/+$/, '')
      const res = await fetch(`${base}/api/livekit/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ link_id: linkId, role }),
      })
      if (!res.ok) {
        throw new Error(`Token error (${res.status})`)
      }
      const payload = await res.json()
      const { token, url } = resolveLiveKitConnection(payload)
      if (disposed) return

      if (room) {
        try {
          await room.disconnect()
        } catch (_) {}
      }

      room = new Room({
        adaptiveStream: false,
        dynacast: true,
      })

      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (disposed) return
        if (state === ConnectionState.Connecting) {
          safeStatus('connecting')
        } else if (state === ConnectionState.Reconnecting) {
          if (onNetworkIssueChange) onNetworkIssueChange(true)
        } else if (state === ConnectionState.Connected) {
          attempt = 0
          if (onNetworkIssueChange) onNetworkIssueChange(false)
          syncAllSubscriptions(room)
        } else if (state === ConnectionState.Disconnected) {
          safeStatus('disconnected')
        }
      })

      room.on(RoomEvent.ParticipantConnected, () => {
        syncAllSubscriptions(room)
      })

      room.on(RoomEvent.ParticipantDisconnected, (participant) => {
        const id = String(participant?.identity || '')
        if (!id.startsWith('admin_') && !id.startsWith('spectator_')) {
          if (onNetworkIssueChange) onNetworkIssueChange(true)
        }
        collectMediaAndEmit(room)
      })

      room.on(RoomEvent.TrackPublished, (publication, participant) => {
        applyPublicationPolicy(publication, participant, room)
        collectMediaAndEmit(room)
      })

      room.on(RoomEvent.TrackSubscribed, (_track, publication, participant) => {
        applyPublicationPolicy(publication, participant, room)
        collectMediaAndEmit(room)
      })

      room.on(RoomEvent.TrackUnsubscribed, () => {
        collectMediaAndEmit(room)
      })

      room.on(RoomEvent.TrackUnpublished, () => {
        collectMediaAndEmit(room)
      })

      room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        if (disposed || !onTelemetry) return
        const id = String(participant?.identity || '')
        if (id.startsWith('admin_') || id.startsWith('spectator_')) return
        if (topic && topic !== 'telemetry') return
        try {
          const parsed = JSON.parse(textDecoder.decode(payload))
          if (parsed?.type === 'telemetry' && parsed.data) {
            onTelemetry(parsed.data)
          }
        } catch (_) {}
      })

      room.on(RoomEvent.Disconnected, () => {
        if (disposed) return
        safeStatus('disconnected')
        const delay = Math.min(2000 * Math.pow(1.5, attempt), 15000)
        attempt += 1
        clearTimeout(reconnectTimer)
        reconnectTimer = setTimeout(connect, delay)
      })

      await room.connect(url, token, { autoSubscribe: false })
      if (disposed) {
        await room.disconnect().catch(() => {})
        return
      }
      syncAllSubscriptions(room)
    } catch (err) {
      console.warn(`[LiveKitViewer:${linkId}] Connection error:`, err)
      if (!disposed) {
        safeStatus('error')
        const delay = Math.min(2500 * Math.pow(1.5, attempt), 15000)
        attempt += 1
        clearTimeout(reconnectTimer)
        reconnectTimer = setTimeout(connect, delay)
      }
    }
  }

  connect()

  const disconnect = () => {
    disposed = true
    clearTimeout(reconnectTimer)
    if (room) {
      const closingRoom = room
      room = null
      closingRoom.disconnect().catch(() => {})
    }
  }

  disconnect.setPreferredView = (nextView) => {
    const normalized = nextView === 'screen' ? 'screen' : 'camera'
    if (activeView === normalized) return
    activeView = normalized
    if (!disposed && room && room.state === ConnectionState.Connected) {
      syncAllSubscriptions(room)
    }
  }

  return disconnect
}
