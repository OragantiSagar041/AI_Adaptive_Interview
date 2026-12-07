import { useEffect, useRef } from 'react'
import { ConnectionState, Room, RoomEvent, Track, VideoPresets } from 'livekit-client'
import { API_BASE_URL } from '../apiConfig'
import { resolveLiveKitConnection } from '../utils/livekitUrl'

/**
 * useCandidateWebRTC
 *
 * Candidate-side LiveKit SFU publisher + telemetry reporter.
 * Connects once to the LiveKit room (room_name = canonical link_id) and publishes
 * cloned local tracks so LiveKit lifecycle events (disconnect/reconnect/unpublish)
 * can NEVER stop or turn off the candidate's main webcam, mic, or recorder tracks.
 *
 * Preserves live AudioContext RMS metering and telemetry reporting via
 * LiveKit DataChannel + POST /api/webrtc/telemetry/{linkId}.
 */
export default function useCandidateWebRTC(
  linkId,
  mediaStreamRef,
  telemetryData,
  monitoringToken,
  secondaryMediaStreamRef = null,
) {
  const roomRef = useRef(null)
  const latestTelemetryRef = useRef(telemetryData)
  const destroyedRef = useRef(false)
  const publishedTracksRef = useRef({
    camera: null, // { sourceTrack, mediaTrack, publication }
    audio: null,
    screen: null,
  })
  const reconnectTimerRef = useRef(null)
  const trackSyncInFlightRef = useRef(false)

  useEffect(() => {
    latestTelemetryRef.current = telemetryData
  }, [telemetryData])

  useEffect(() => {
    if (!linkId || !monitoringToken) return undefined
    destroyedRef.current = false

    const baseUrl = (API_BASE_URL || '').replace(/\/+$/, '')

    const unpublishSlot = async (room, slotName) => {
      const current = publishedTracksRef.current[slotName]
      if (!current) return
      publishedTracksRef.current[slotName] = null
      try {
        if (room && room.state !== ConnectionState.Disconnected && current.mediaTrack) {
          await room.localParticipant.unpublishTrack(current.mediaTrack, true)
        }
      } catch (_) {
        // Track or room may already be closed
      }
      // Clean up our internal clone only (never the parent's sourceTrack)
      try {
        if (current.mediaTrack && current.mediaTrack !== current.sourceTrack) {
          current.mediaTrack.stop()
        }
      } catch (_) {}
    }

    const syncTracks = async () => {
      const room = roomRef.current
      if (!room || room.state !== ConnectionState.Connected || destroyedRef.current) return
      if (trackSyncInFlightRef.current) return
      trackSyncInFlightRef.current = true

      try {
        const primaryStream = mediaStreamRef?.current || null
        const secondaryStream = secondaryMediaStreamRef?.current || null

        const desiredCamera =
          primaryStream?.getVideoTracks()?.find((t) => t.readyState === 'live') || null
        const desiredAudio =
          secondaryStream?.getAudioTracks()?.find((t) => t.readyState === 'live') ||
          primaryStream?.getAudioTracks()?.find((t) => t.readyState === 'live') ||
          null
        const rawScreen =
          secondaryStream?.getVideoTracks()?.find((t) => t.readyState === 'live') || null
        const desiredScreen =
          rawScreen && rawScreen.id !== desiredCamera?.id ? rawScreen : null

        // 1. Camera video (clone source track + 540p cap + Simulcast 360p/180p)
        const curCam = publishedTracksRef.current.camera
        if (
          curCam &&
          (curCam.sourceTrack !== desiredCamera ||
            curCam.sourceTrack.readyState !== 'live' ||
            curCam.mediaTrack.readyState !== 'live')
        ) {
          await unpublishSlot(room, 'camera')
        }
        if (desiredCamera && !publishedTracksRef.current.camera) {
          const camClone = desiredCamera.clone()
          const pub = await room.localParticipant.publishTrack(camClone, {
            name: 'camera',
            source: Track.Source.Camera,
            simulcast: true,
            videoEncoding: {
              maxBitrate: 450_000,
              maxFramerate: 15,
            },
            videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h180],
          })
          publishedTracksRef.current.camera = {
            sourceTrack: desiredCamera,
            mediaTrack: camClone,
            publication: pub,
          }
        }

        // 2. Microphone audio (clone source track)
        const curAud = publishedTracksRef.current.audio
        if (
          curAud &&
          (curAud.sourceTrack !== desiredAudio ||
            curAud.sourceTrack.readyState !== 'live' ||
            curAud.mediaTrack.readyState !== 'live')
        ) {
          await unpublishSlot(room, 'audio')
        }
        if (desiredAudio && !publishedTracksRef.current.audio) {
          const audClone = desiredAudio.clone()
          const pub = await room.localParticipant.publishTrack(audClone, {
            name: 'microphone',
            source: Track.Source.Microphone,
          })
          publishedTracksRef.current.audio = {
            sourceTrack: desiredAudio,
            mediaTrack: audClone,
            publication: pub,
          }
        }

        // 3. Screen share video (clone source track)
        const curScr = publishedTracksRef.current.screen
        if (
          curScr &&
          (curScr.sourceTrack !== desiredScreen ||
            curScr.sourceTrack.readyState !== 'live' ||
            curScr.mediaTrack.readyState !== 'live')
        ) {
          await unpublishSlot(room, 'screen')
        }
        if (desiredScreen && !publishedTracksRef.current.screen) {
          const scrClone = desiredScreen.clone()
          const pub = await room.localParticipant.publishTrack(scrClone, {
            name: 'screen',
            source: Track.Source.ScreenShare,
            simulcast: true,
            videoEncoding: {
              maxBitrate: 550_000,
              maxFramerate: 10,
            },
            videoSimulcastLayers: [VideoPresets.h360],
          })
          publishedTracksRef.current.screen = {
            sourceTrack: desiredScreen,
            mediaTrack: scrClone,
            publication: pub,
          }
        }
      } catch (err) {
        console.warn('[CandidateLiveKit] Track publish/sync error:', err)
      } finally {
        trackSyncInFlightRef.current = false
      }
    }

    const connectRoom = async (attempt = 0) => {
      if (destroyedRef.current) return
      try {
        const res = await fetch(`${baseUrl}/api/livekit/token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${monitoringToken}`,
          },
          body: JSON.stringify({ link_id: linkId, role: 'candidate' }),
        })
        if (!res.ok) {
          throw new Error(`LiveKit token HTTP ${res.status}`)
        }
        const payload = await res.json()
        const { token, url } = resolveLiveKitConnection(payload)
        if (destroyedRef.current) return

        if (roomRef.current) {
          try {
            await roomRef.current.disconnect(false)
          } catch (_) {}
        }

        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: false,
        })
        roomRef.current = room

        room.on(RoomEvent.Connected, () => {
          console.log('[CandidateLiveKit] Connected to SFU room')
          syncTracks()
        })

        room.on(RoomEvent.Reconnected, () => {
          console.log('[CandidateLiveKit] Reconnected to SFU room')
          syncTracks()
        })

        room.on(RoomEvent.Disconnected, () => {
          Object.values(publishedTracksRef.current).forEach((entry) => {
            try {
              if (entry?.mediaTrack && entry.mediaTrack !== entry.sourceTrack) {
                entry.mediaTrack.stop()
              }
            } catch (_) {}
          })
          publishedTracksRef.current = { camera: null, audio: null, screen: null }
          if (!destroyedRef.current) {
            const delay = Math.min(2000 * Math.pow(1.5, attempt), 15000)
            clearTimeout(reconnectTimerRef.current)
            reconnectTimerRef.current = setTimeout(() => connectRoom(attempt + 1), delay)
          }
        })

        await room.connect(url, token)
        await syncTracks()
      } catch (err) {
        console.warn('[CandidateLiveKit] Connection failed:', err)
        if (!destroyedRef.current) {
          const delay = Math.min(2500 * Math.pow(1.5, attempt), 20000)
          clearTimeout(reconnectTimerRef.current)
          reconnectTimerRef.current = setTimeout(() => connectRoom(attempt + 1), delay)
        }
      }
    }

    connectRoom(0)
    const trackPollId = setInterval(syncTracks, 2000)

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !destroyedRef.current) {
        const state = roomRef.current?.state
        if (!roomRef.current || state === ConnectionState.Disconnected) {
          clearTimeout(reconnectTimerRef.current)
          connectRoom(0)
        } else {
          syncTracks()
        }
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleVisibilityChange)

    return () => {
      destroyedRef.current = true
      clearInterval(trackPollId)
      clearTimeout(reconnectTimerRef.current)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleVisibilityChange)

      const room = roomRef.current
      roomRef.current = null
      ;(async () => {
        if (room) {
          await unpublishSlot(room, 'camera')
          await unpublishSlot(room, 'audio')
          await unpublishSlot(room, 'screen')
          try {
            await room.disconnect(false)
          } catch (_) {}
        }
      })()
      publishedTracksRef.current = { camera: null, audio: null, screen: null }
    }
  }, [linkId, mediaStreamRef, monitoringToken, secondaryMediaStreamRef])

  // ─── Telemetry heartbeat & LiveKit DataChannel broadcast ──────────────────
  useEffect(() => {
    if (!linkId || !monitoringToken) return undefined

    let audioContext = null
    let analyser = null
    let audioData = null
    let measuredStream = null
    const textEncoder = new TextEncoder()

    const measureAudioLevel = () => {
      const stream = mediaStreamRef?.current
      if (!stream?.getAudioTracks().some((t) => t.readyState === 'live')) return 0
      try {
        if (!analyser || measuredStream !== stream) {
          audioContext?.close().catch(() => {})
          audioContext = new (window.AudioContext || window.webkitAudioContext)()
          const source = audioContext.createMediaStreamSource(stream)
          analyser = audioContext.createAnalyser()
          analyser.fftSize = 512
          source.connect(analyser)
          audioData = new Uint8Array(analyser.fftSize)
          measuredStream = stream
        }
        if (audioContext.state === 'suspended') audioContext.resume().catch(() => {})
        analyser.getByteTimeDomainData(audioData)
        let sumSq = 0
        for (const s of audioData) {
          const n = (s - 128) / 128
          sumSq += n * n
        }
        return Math.min(100, Math.round(Math.sqrt(sumSq / audioData.length) * 300))
      } catch {
        return 0
      }
    }

    const sendTelemetry = async () => {
      const current = latestTelemetryRef.current
      if (!current) return

      const payload = { ...current, audio_level: measureAudioLevel() }

      const room = roomRef.current
      if (room && room.state === ConnectionState.Connected) {
        try {
          const encoded = textEncoder.encode(
            JSON.stringify({ type: 'telemetry', data: payload }),
          )
          room.localParticipant.publishData(encoded, {
            reliable: false,
            topic: 'telemetry',
          })
        } catch (_) {}
      }

      try {
        const baseUrl = (API_BASE_URL || '').replace(/\/+$/, '')
        await fetch(`${baseUrl}/api/webrtc/telemetry/${linkId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${monitoringToken}`,
          },
          body: JSON.stringify(payload),
        })
      } catch (_) {
        // Non-fatal telemetry retry next interval
      }
    }

    sendTelemetry()
    const intervalId = setInterval(sendTelemetry, 5000)

    return () => {
      clearInterval(intervalId)
      audioContext?.close().catch(() => {})
    }
  }, [linkId, mediaStreamRef, monitoringToken])

  return roomRef
}
