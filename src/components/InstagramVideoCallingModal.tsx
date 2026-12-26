import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Phone, PhoneOff, Mic, MicOff, Video, VideoOff, FlipHorizontal, Volume2,
  VolumeX, Sparkles, Heart, MessageSquare, Send, Wifi, RefreshCw, AlertCircle,
  Loader2, Radio, Music
} from 'lucide-react';
import { Socket } from 'socket.io-client';
import {
  FriendRingtoneMeta,
  getSavedFriendRingtone,
  startIncomingCall,
  stopIncomingCallRingtone,
  playOutgoingCallRingback,
  playCallConnectedSound,
  playCallEndedSound,
  playMessageSentSound,
  playMessageReceivedSound,
  getSavedCustomRingtone,
  stopAllCallSounds,
  unlockAudioEngine,
} from '../utils/soundEffects';
import { FriendRingtonePickerDrawer } from './FriendRingtonePickerDrawer';
import { BrandMark } from './BrandMark';

export interface CallSessionInfo {
  callId: string;
  partnerId: string;
  partnerName: string;
  partnerProfileId: string;
  partnerAvatar: string;
  callType: 'video' | 'audio';
  isIncoming?: boolean;
  peerSocketId?: string;
  ringtoneUrl?: string;
  ringtoneTitle?: string;
  ringtoneArtist?: string;
  ringtoneClipStart?: number;
  ringtoneClipEnd?: number;
}

interface Props {
  session: CallSessionInfo;
  currentUserId: string;
  currentUserName: string;
  currentUserProfileId: string;
  currentUserAvatar?: string;
  socket: Socket | null;
  iceServers?: RTCIceServer[];
  onEndCall: () => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

type CallStatus =
  | 'outgoing_calling'
  | 'outgoing_ringing'
  | 'incoming_ringing'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'unavailable'
  | 'declined'
  | 'ended';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
      'stun:stun3.l.google.com:19302',
      'stun:global.stun.twilio.com:3478',
    ],
  },
];

const CALL_FILTERS = [
  { id: 'normal', name: 'Original', css: 'none' },
  { id: 'beauty', name: 'Beauty Glow', css: 'brightness(1.1) contrast(1.05) saturate(1.15)' },
  { id: 'soft', name: 'Soft Light', css: 'brightness(1.15) contrast(0.95)' },
  { id: 'warm', name: 'Warm Sunset', css: 'sepia(0.25) saturate(1.3) brightness(1.05)' },
  { id: 'cinematic', name: 'Teal & Orange', css: 'contrast(1.2) saturate(1.2) hue-rotate(-10deg)' },
  { id: 'noir', name: 'Noir B&W', css: 'grayscale(1) contrast(1.3)' },
];

export const InstagramVideoCallingModal: React.FC<Props> = ({
  session,
  currentUserId,
  currentUserName,
  currentUserProfileId,
  currentUserAvatar,
  socket,
  iceServers,
  onEndCall,
  showToast,
}) => {
  const [callStatus, setCallStatus] = useState<CallStatus>(
    session.isIncoming ? 'incoming_ringing' : 'outgoing_calling'
  );
  const [statusMessage, setStatusMessage] = useState<string>(
    session.isIncoming ? 'Incoming call...' : 'Connecting to network...'
  );

  // Media states
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(session.callType === 'audio');
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [activeCallFilter, setActiveCallFilter] = useState(CALL_FILTERS[0]);
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [showRingtonePicker, setShowRingtonePicker] = useState(false);
  const targetRingtoneKey = session.partnerId || session.partnerProfileId || 'default';
  const [selectedFriendRingtone, setSelectedFriendRingtone] = useState<FriendRingtoneMeta | null>(() => {
    if (session.isIncoming && session.ringtoneUrl) {
      return {
        url: session.ringtoneUrl,
        title: session.ringtoneTitle || 'Friend Call Ringtone',
        artist: session.ringtoneArtist || undefined,
        clipStart: session.ringtoneClipStart,
        clipEnd: session.ringtoneClipEnd,
      };
    }
    return getSavedFriendRingtone(session.partnerId || session.partnerProfileId || 'default');
  });
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  // Call metrics & duration
  const [durationSec, setDurationSec] = useState(0);
  const [networkLabel, setNetworkLabel] = useState<string>('Connecting...');

  // In-call messaging & reactions
  const [inCallMessages, setInCallMessages] = useState<
    Array<{ id: string; sender: string; text: string; isSelf: boolean }>
  >([]);
  const [inCallInput, setInCallInput] = useState('');
  const [floatingHearts, setFloatingHearts] = useState<Array<{ id: number; x: number }>>([]);

  // Refs for WebRTC & DOM elements
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const acceptedRef = useRef<boolean>(false);
  const inviteSentRef = useRef<boolean>(false);
  const cleanedUpRef = useRef<boolean>(false);
  const autoCloseTimerRef = useRef<number | null>(null);
  const isSpeakerOnRef = useRef<boolean>(isSpeakerOn);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  // Draggable floating self-view PiP state (works smoothly on both phone touch & PC mouse)
  const callStageRef = useRef<HTMLDivElement>(null);
  const pipBoxRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingPip, setIsDraggingPip] = useState(false);

  const clampPipPosition = useCallback((x: number, y: number) => {
    const stage = callStageRef.current;
    const pip = pipBoxRef.current;
    const stageW = stage?.clientWidth || 360;
    const stageH = stage?.clientHeight || 640;
    const pipW = pip?.offsetWidth || 84;
    const pipH = pip?.offsetHeight || 112;
    const pad = 10;
    const maxX = Math.max(pad, stageW - pipW - pad);
    const maxY = Math.max(pad, stageH - pipH - pad);
    return {
      x: Math.min(Math.max(x, pad), maxX),
      y: Math.min(Math.max(y, pad), maxY),
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setPipPos((prev) => (prev ? clampPipPosition(prev.x, prev.y) : prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [clampPipPosition]);

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const stage = callStageRef.current;
    const pip = pipBoxRef.current;
    if (!stage || !pip) return;
    e.preventDefault();
    e.stopPropagation();

    const stageRect = stage.getBoundingClientRect();
    const pipRect = pip.getBoundingClientRect();
    const origX = pipPos ? pipPos.x : pipRect.left - stageRect.left;
    const origY = pipPos ? pipPos.y : pipRect.top - stageRect.top;

    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
    };
    setPipPos({ x: origX, y: origY });
    setIsDraggingPip(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const nextX = drag.origX + (e.clientX - drag.startX);
    const nextY = drag.origY + (e.clientY - drag.startY);
    setPipPos(clampPipPosition(nextX, nextY));
  };

  const handlePipPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDraggingPip(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  useEffect(() => {
    isSpeakerOnRef.current = isSpeakerOn;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = !isSpeakerOn;
      if (isSpeakerOn && remoteVideoRef.current.srcObject) {
        remoteVideoRef.current.play().catch(() => setNeedsAudioUnlock(true));
      }
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = !isSpeakerOn;
      if (isSpeakerOn && remoteAudioRef.current.srcObject) {
        remoteAudioRef.current.play().catch(() => setNeedsAudioUnlock(true));
      }
    }
  }, [isSpeakerOn]);

  const spawnFloatingHeart = useCallback(() => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    const x = Math.floor(Math.random() * 60) + 20;
    setFloatingHearts((prev) => [...prev, { id, x }]);
    window.setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
    }, 2000);
  }, []);

  const attachRemoteMedia = useCallback((stream: MediaStream) => {
    remoteStreamRef.current = stream;
    setHasRemoteStream(true);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = stream;
      remoteVideoRef.current.muted = !isSpeakerOnRef.current;
      remoteVideoRef.current
        .play()
        .then(() => setNeedsAudioUnlock(false))
        .catch(() => setNeedsAudioUnlock(true));
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = stream;
      remoteAudioRef.current.muted = !isSpeakerOnRef.current;
      remoteAudioRef.current
        .play()
        .then(() => setNeedsAudioUnlock(false))
        .catch(() => setNeedsAudioUnlock(true));
    }
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.enabled = false;
          t.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    setLocalStream(null);
  }, []);

  const cleanupPeerConnection = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
    pendingOfferRef.current = null;
    remoteStreamRef.current = null;
    setHasRemoteStream(false);
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, []);

  const scheduleAutoClose = useCallback(
    (delayMs = 2600) => {
      if (autoCloseTimerRef.current) window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = window.setTimeout(() => {
        onEndCall();
      }, delayMs);
    },
    [onEndCall]
  );

  // Acquire mic (and camera for video calls) with graceful audio-only fallback
  const acquireLocalMedia = useCallback(
    async (wantVideo: boolean, facing: 'user' | 'environment'): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaWarning('Browser does not support camera/microphone access.');
        return null;
      }

      if (localStreamRef.current?.getTracks().some((t) => t.readyState === 'live')) {
        return localStreamRef.current;
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: wantVideo
            ? {
                facingMode: { ideal: facing },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              }
            : false,
        });
        setMediaWarning(null);
        localStreamRef.current = stream;
        setLocalStream(stream);
        return stream;
      } catch {
        // Fallback to audio-only so users can still talk if camera is unavailable/denied
        if (wantVideo) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            setIsCameraOff(true);
            setMediaWarning('Camera unavailable — continuing with voice audio.');
            localStreamRef.current = audioOnly;
            setLocalStream(audioOnly);
            return audioOnly;
          } catch {}
        }
        setMediaWarning('Microphone/Camera permission blocked. Enable permission to talk.');
        showToast('Microphone/Camera permission needed to talk.', 'error');
        return null;
      }
    },
    [showToast]
  );

  // Flush buffered ICE candidates once remoteDescription is set
  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingCandidatesRef.current.length === 0) return;
    const queue = pendingCandidatesRef.current.splice(0, pendingCandidatesRef.current.length);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    }
  }, []);

  // Build RTCPeerConnection for this callId
  const ensurePeerConnection = useCallback(
    async (withMedia = true): Promise<RTCPeerConnection | null> => {
      if (pcRef.current) return pcRef.current;
      if (!socket) return null;

      let activeLocalStream = localStreamRef.current;
      if (withMedia && (!activeLocalStream || !activeLocalStream.getTracks().some((t) => t.readyState === 'live'))) {
        activeLocalStream = await acquireLocalMedia(session.callType === 'video' && !isCameraOff, facingMode);
      }

      const servers = iceServers?.length ? iceServers : DEFAULT_ICE_SERVERS;
      const pc = new RTCPeerConnection({
        iceServers: servers,
        iceCandidatePoolSize: 4,
      });

      if (activeLocalStream) {
        activeLocalStream.getTracks().forEach((track) => {
          pc.addTrack(track, activeLocalStream!);
        });
      }

      pc.ontrack = (event) => {
        const stream = event.streams?.[0];
        if (stream) {
          attachRemoteMedia(stream);
        } else if (event.track) {
          const combined = remoteStreamRef.current || new MediaStream();
          if (!combined.getTracks().some((t) => t.id === event.track.id)) {
            combined.addTrack(event.track);
          }
          attachRemoteMedia(combined);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('direct-webrtc-ice-candidate', {
            callId: session.callId,
            candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
          });
        }
      };

      const syncConnectionState = () => {
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        if (ice === 'connected' || ice === 'completed' || conn === 'connected') {
          setCallStatus('connected');
          setNetworkLabel('Live · Connected');
          setStatusMessage('Connected');
        } else if (ice === 'checking' || conn === 'connecting') {
          setCallStatus((prev) => (prev === 'connected' ? 'reconnecting' : 'connecting'));
          setNetworkLabel('Connecting...');
        } else if (ice === 'disconnected') {
          setCallStatus('reconnecting');
          setNetworkLabel('Reconnecting...');
        } else if (ice === 'failed' || conn === 'failed') {
          setCallStatus('failed');
          setNetworkLabel('Connection Failed');
          setStatusMessage('Network path failed. Tap Retry to reconnect.');
        }
      };

      pc.oniceconnectionstatechange = syncConnectionState;
      pc.onconnectionstatechange = syncConnectionState;

      pcRef.current = pc;
      return pc;
    },
    [socket, acquireLocalMedia, session.callType, session.callId, isCameraOff, facingMode, iceServers, attachRemoteMedia]
  );

  // Process a received WebRTC offer (callee side, or renegotiation/ICE restart)
  const handleRemoteOffer = useCallback(
    async (offer: RTCSessionDescriptionInit) => {
      if (!socket) return;
      const pc = await ensurePeerConnection(true);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('direct-webrtc-answer', {
          callId: session.callId,
          answer: pc.localDescription,
        });
      } catch (err) {
        console.error('Direct WebRTC offer handling error:', err);
        setCallStatus('failed');
        setStatusMessage('Could not establish peer connection.');
      }
    },
    [socket, ensurePeerConnection, flushPendingCandidates, session.callId]
  );

  // Caller initiates WebRTC offer (also used for ICE restart retry)
  const createAndSendOffer = useCallback(
    async (iceRestart = false) => {
      if (!socket) return;
      const pc = await ensurePeerConnection(true);
      if (!pc) return;
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: session.callType === 'video',
          iceRestart,
        });
        await pc.setLocalDescription(offer);
        socket.emit('direct-webrtc-offer', {
          callId: session.callId,
          offer: pc.localDescription,
        });
      } catch (err) {
        console.error('Direct WebRTC offer creation error:', err);
        setCallStatus('failed');
        setStatusMessage('Failed to start media connection.');
      }
    },
    [socket, ensurePeerConnection, session.callType, session.callId]
  );

  // Attach local preview stream to DOM element whenever view changes
  useEffect(() => {
    if (localVideoRef.current && localStream && !isCameraOff) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch(() => {});
    }
  }, [localStream, callStatus, isCameraOff, facingMode]);

  // Attach remote stream whenever connected view mounts
  useEffect(() => {
    if (remoteStreamRef.current) {
      if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
        remoteVideoRef.current.muted = !isSpeakerOnRef.current;
        remoteVideoRef.current.play().catch(() => setNeedsAudioUnlock(true));
      }
      if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
        remoteAudioRef.current.muted = !isSpeakerOnRef.current;
        remoteAudioRef.current.play().catch(() => setNeedsAudioUnlock(true));
      }
    }
  }, [callStatus, hasRemoteStream]);

  // Sync mute & camera enabled flags to live tracks
  useEffect(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !isMuted;
      });
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !isCameraOff;
      });
    }
  }, [isMuted, isCameraOff]);

  // Start local preview immediately for outgoing calls
  useEffect(() => {
    if (!session.isIncoming) {
      acquireLocalMedia(session.callType === 'video', 'user');
    }
  }, [session.isIncoming, session.callType, acquireLocalMedia]);

  // Send direct-call-invite once socket is ready (caller side)
  useEffect(() => {
    if (session.isIncoming || inviteSentRef.current) return;
    if (!socket) {
      setCallStatus('unavailable');
      setStatusMessage('Not connected to signaling server. Please check your internet.');
      return;
    }

    const sendInvite = () => {
      if (inviteSentRef.current) return;
      inviteSentRef.current = true;
      setStatusMessage('Calling user...');
      const friendTone =
        selectedFriendRingtone ||
        getSavedFriendRingtone(session.partnerId || session.partnerProfileId || '');
      const fallbackTone = getSavedCustomRingtone();
      const outgoingToneUrl = friendTone?.url || (fallbackTone?.url && fallbackTone.url !== '__idb_ringtone__' ? fallbackTone.url : '');
      const outgoingToneTitle = friendTone?.title || fallbackTone?.name || '';
      const outgoingToneArtist = friendTone?.artist || '';
      const outgoingClipStart = friendTone?.url ? friendTone.clipStart : fallbackTone?.clipStart;
      const outgoingClipEnd = friendTone?.url ? friendTone.clipEnd : fallbackTone?.clipEnd;
      socket.emit('direct-call-invite', {
        callId: session.callId,
        fromUserId: currentUserId,
        fromProfileId: currentUserProfileId,
        fromName: currentUserName,
        fromAvatar: currentUserAvatar || '',
        toUserId: session.partnerId,
        toProfileId: session.partnerProfileId,
        callType: session.callType,
        ringtoneUrl: outgoingToneUrl,
        ringtoneTitle: outgoingToneTitle,
        ringtoneArtist: outgoingToneArtist,
        ringtoneClipStart: outgoingClipStart,
        ringtoneClipEnd: outgoingClipEnd,
      });
    };

    if (socket.connected) {
      sendInvite();
    } else {
      setStatusMessage('Connecting to server...');
      socket.once('connect', sendInvite);
      return () => {
        socket.off('connect', sendInvite);
      };
    }
  }, [
    socket,
    session.isIncoming,
    session.callId,
    session.partnerId,
    session.partnerProfileId,
    session.callType,
    currentUserId,
    currentUserProfileId,
    currentUserName,
    currentUserAvatar,
  ]);

  // Real-time Socket.IO signaling listeners for this specific callId
  useEffect(() => {
    if (!socket) return;

    const onRinging = (data: { callId: string }) => {
      if (data?.callId !== session.callId) return;
      setCallStatus('outgoing_ringing');
      setStatusMessage('Ringing...');
    };

    const onUnavailable = (data: { callId: string; reason?: string; message?: string }) => {
      if (data?.callId !== session.callId) return;
      stopIncomingCallRingtone();
      stopAllCallSounds();
      playCallEndedSound();
      const msg =
        data.message ||
        (data.reason === 'busy'
          ? 'User is busy on another call.'
          : 'No answer. Please try again later.');
      showToast(msg, 'info');
      cleanupPeerConnection();
      stopLocalMedia();
      onEndCall();
    };

    const onAccepted = async (data: { callId: string }) => {
      if (data?.callId !== session.callId) return;
      stopAllCallSounds();
      playCallConnectedSound();
      acceptedRef.current = true;
      setCallStatus('connecting');
      setStatusMessage('Establishing live connection...');
      setNetworkLabel('Connecting...');
      await createAndSendOffer(false);
    };

    const onAcceptedAck = (data: { callId: string }) => {
      if (data?.callId !== session.callId) return;
      acceptedRef.current = true;
      if (pendingOfferRef.current) {
        const offer = pendingOfferRef.current;
        pendingOfferRef.current = null;
        handleRemoteOffer(offer);
      }
    };

    const onDeclined = (data: { callId: string; reason?: string }) => {
      if (data?.callId !== session.callId) return;
      stopIncomingCallRingtone();
      stopAllCallSounds();
      playCallEndedSound();
      const msg =
        data.reason === 'busy'
          ? 'User is busy on another call.'
          : `${session.partnerName} declined the call.`;
      showToast(msg, 'info');
      cleanupPeerConnection();
      stopLocalMedia();
      onEndCall();
    };

    const onEnded = (data: { callId?: string; reason?: string }) => {
      if (data?.callId && data.callId !== session.callId) return;
      stopIncomingCallRingtone();
      stopAllCallSounds();
      playCallEndedSound();
      const msg =
        data?.reason === 'answered_elsewhere'
          ? 'Answered on another tab or device.'
          : data?.reason === 'peer_disconnected'
          ? `${session.partnerName} lost connection.`
          : data?.reason === 'timeout'
          ? 'No answer. Call ended.'
          : 'Call ended.';
      showToast(msg, 'info');
      cleanupPeerConnection();
      stopLocalMedia();
      onEndCall();
    };

    const onOffer = async (data: { callId: string; offer: RTCSessionDescriptionInit }) => {
      if (data?.callId !== session.callId || !data.offer) return;
      if (session.isIncoming && !acceptedRef.current) {
        pendingOfferRef.current = data.offer;
        return;
      }
      await handleRemoteOffer(data.offer);
    };

    const onAnswer = async (data: { callId: string; answer: RTCSessionDescriptionInit }) => {
      if (data?.callId !== session.callId || !data.answer) return;
      const pc = pcRef.current;
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
        await flushPendingCandidates(pc);
      } catch (err) {
        console.error('Direct WebRTC answer error:', err);
      }
    };

    const onIceCandidate = async (data: { callId: string; candidate: RTCIceCandidateInit }) => {
      if (data?.callId !== session.callId || !data.candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {}
      } else {
        pendingCandidatesRef.current.push(data.candidate);
      }
    };

    const onChat = (data: { callId: string; sender: string; text: string }) => {
      if (data?.callId !== session.callId || !data.text) return;
      setInCallMessages((prev) => [
        ...prev,
        { id: `msg-${Date.now()}-${Math.random()}`, sender: data.sender, text: data.text, isSelf: false },
      ]);
      playMessageReceivedSound();
      setShowChatDrawer(true);
    };

    const onReaction = (data: { callId: string }) => {
      if (data?.callId !== session.callId) return;
      spawnFloatingHeart();
    };

    socket.on('direct-call-ringing', onRinging);
    socket.on('direct-call-unavailable', onUnavailable);
    socket.on('direct-call-accepted', onAccepted);
    socket.on('direct-call-accepted-ack', onAcceptedAck);
    socket.on('direct-call-declined', onDeclined);
    socket.on('direct-call-ended', onEnded);
    socket.on('direct-webrtc-offer', onOffer);
    socket.on('direct-webrtc-answer', onAnswer);
    socket.on('direct-webrtc-ice-candidate', onIceCandidate);
    socket.on('direct-call-chat', onChat);
    socket.on('direct-call-reaction', onReaction);

    return () => {
      socket.off('direct-call-ringing', onRinging);
      socket.off('direct-call-unavailable', onUnavailable);
      socket.off('direct-call-accepted', onAccepted);
      socket.off('direct-call-accepted-ack', onAcceptedAck);
      socket.off('direct-call-declined', onDeclined);
      socket.off('direct-call-ended', onEnded);
      socket.off('direct-webrtc-offer', onOffer);
      socket.off('direct-webrtc-answer', onAnswer);
      socket.off('direct-webrtc-ice-candidate', onIceCandidate);
      socket.off('direct-call-chat', onChat);
      socket.off('direct-call-reaction', onReaction);
    };
  }, [
    socket,
    session.callId,
    session.isIncoming,
    session.partnerName,
    cleanupPeerConnection,
    createAndSendOffer,
    handleRemoteOffer,
    flushPendingCandidates,
    spawnFloatingHeart,
    scheduleAutoClose,
  ]);

  // Call sound feedback: play saved custom/friend/IndexedDB ringtone immediately from dial until received or ended
  const isOutgoingDialing = callStatus === 'outgoing_calling' || callStatus === 'outgoing_ringing';
  const isIncomingRinging = callStatus === 'incoming_ringing';
  const friendRingUrl = selectedFriendRingtone?.url || '';
  const friendRingTitle = selectedFriendRingtone?.title || '';
  const friendRingArtist = selectedFriendRingtone?.artist || '';
  const friendRingStart = selectedFriendRingtone?.clipStart;
  const friendRingEnd = selectedFriendRingtone?.clipEnd;

  useEffect(() => {
    if (isOutgoingDialing) {
      unlockAudioEngine();
      playOutgoingCallRingback(
        friendRingUrl
          ? {
              url: friendRingUrl,
              title: friendRingTitle,
              artist: friendRingArtist,
              clipStart: friendRingStart,
              clipEnd: friendRingEnd,
            }
          : null
      );
      return () => stopAllCallSounds();
    }
    if (isIncomingRinging) {
      unlockAudioEngine();
      startIncomingCall(
        session.partnerName,
        session.ringtoneUrl
          ? {
              url: session.ringtoneUrl,
              title: session.ringtoneTitle,
              artist: session.ringtoneArtist,
              clipStart: session.ringtoneClipStart,
              clipEnd: session.ringtoneClipEnd,
            }
          : null
      );
      return () => stopIncomingCallRingtone();
    }
    stopAllCallSounds();
  }, [
    isOutgoingDialing,
    isIncomingRinging,
    friendRingUrl,
    friendRingTitle,
    friendRingArtist,
    friendRingStart,
    friendRingEnd,
    session.partnerName,
    session.ringtoneUrl,
    session.ringtoneTitle,
    session.ringtoneArtist,
    session.ringtoneClipStart,
    session.ringtoneClipEnd,
  ]);

  // Duration counter while genuinely connected
  useEffect(() => {
    if (callStatus !== 'connected') return;
    const timer = window.setInterval(() => {
      setDurationSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callStatus]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      cleanedUpRef.current = true;
      if (autoCloseTimerRef.current) window.clearTimeout(autoCloseTimerRef.current);
      stopAllCallSounds();
      cleanupPeerConnection();
      stopLocalMedia();
    };
  }, [cleanupPeerConnection, stopLocalMedia]);

  const handleAcceptIncoming = async () => {
    stopIncomingCallRingtone();
    unlockAudioEngine();
    stopAllCallSounds();
    acceptedRef.current = true;
    setCallStatus('connecting');
    setStatusMessage('Preparing camera & microphone...');
    setNetworkLabel('Connecting...');

    await ensurePeerConnection(true);
    playCallConnectedSound();

    if (socket) {
      socket.emit('direct-call-accept', {
        callId: session.callId,
        calleeName: currentUserName,
        calleeProfileId: currentUserProfileId,
        calleeAvatar: currentUserAvatar || '',
      });
    }

    if (pendingOfferRef.current) {
      const offer = pendingOfferRef.current;
      pendingOfferRef.current = null;
      await handleRemoteOffer(offer);
    }
  };

  const handleDeclineIncoming = () => {
    stopIncomingCallRingtone();
    stopAllCallSounds();
    playCallEndedSound();
    if (socket) {
      socket.emit('direct-call-decline', { callId: session.callId, reason: 'declined' });
    }
    cleanupPeerConnection();
    stopLocalMedia();
    onEndCall();
  };

  const handleHangup = () => {
    stopIncomingCallRingtone();
    stopAllCallSounds();
    playCallEndedSound();
    if (socket && !['unavailable', 'declined', 'ended'].includes(callStatus)) {
      socket.emit('direct-call-end', { callId: session.callId });
    }
    cleanupPeerConnection();
    stopLocalMedia();
    onEndCall();
  };

  const handleRetryConnection = async () => {
    setCallStatus('connecting');
    setNetworkLabel('Reconnecting...');
    setStatusMessage('Restarting network connection...');
    await createAndSendOffer(true);
  };

  const handleUnlockAudio = () => {
    unlockAudioEngine();
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = !isSpeakerOn;
      remoteVideoRef.current.play().then(() => setNeedsAudioUnlock(false)).catch(() => {});
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = !isSpeakerOn;
      remoteAudioRef.current.play().then(() => setNeedsAudioUnlock(false)).catch(() => {});
    }
  };

  const toggleMic = () => {
    const next = !isMuted;
    setIsMuted(next);
    showToast(next ? 'Microphone muted' : 'Microphone unmuted', 'info');
  };

  const toggleCamera = () => {
    const next = !isCameraOff;
    setIsCameraOff(next);
    showToast(next ? 'Camera turned off' : 'Camera turned on', 'info');
  };

  const switchCameraFacingRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const onAiCallControl = (ev: Event) => {
      const cmd = (ev as CustomEvent<{ control?: string }>).detail?.control;
      if (!cmd) return;
      if (cmd === 'mute') {
        setIsMuted(true);
        showToast('Microphone muted', 'info');
      } else if (cmd === 'unmute') {
        setIsMuted(false);
        showToast('Microphone unmuted', 'info');
      } else if (cmd === 'toggle-mute') {
        setIsMuted((prev) => {
          const next = !prev;
          showToast(next ? 'Microphone muted' : 'Microphone unmuted', 'info');
          return next;
        });
      } else if (cmd === 'camera-off') {
        setIsCameraOff(true);
        showToast('Camera turned off', 'info');
      } else if (cmd === 'camera-on') {
        setIsCameraOff(false);
        showToast('Camera turned on', 'info');
      } else if (cmd === 'toggle-camera') {
        setIsCameraOff((prev) => {
          const next = !prev;
          showToast(next ? 'Camera turned off' : 'Camera turned on', 'info');
          return next;
        });
      } else if (cmd === 'switch-camera') {
        if (switchCameraFacingRef.current) {
          void switchCameraFacingRef.current();
        }
      } else if (cmd === 'open-ringtone-picker') {
        setShowRingtonePicker(true);
      }
    };
    window.addEventListener('orio-ai-call-control', onAiCallControl);
    return () => window.removeEventListener('orio-ai-call-control', onAiCallControl);
  }, [showToast]);

  const toggleSpeaker = () => {
    unlockAudioEngine();
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    showToast(next ? 'Speaker ON' : 'Speaker Muted', 'info');
  };

  const switchCameraFacing = async () => {
    if (session.callType !== 'video' || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    const currentVideoTrack = localStreamRef.current?.getVideoTracks()[0];
    const currentDeviceId = currentVideoTrack?.getSettings?.().deviceId;

    const acquireByDeviceCycle = async (): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices.enumerateDevices) return null;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
        if (cams.length < 2) return null;
        const idx = cams.findIndex((c) => c.deviceId === currentDeviceId);
        const nextCam = cams[(idx + 1) % cams.length];
        return await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: nextCam.deviceId } },
          audio: false,
        });
      } catch {
        return null;
      }
    };

    try {
      let newVideoStream: MediaStream | null = null;
      try {
        newVideoStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacing } },
          audio: false,
        });
      } catch {
        try {
          newVideoStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: nextFacing } },
            audio: false,
          });
        } catch {
          newVideoStream = await acquireByDeviceCycle();
        }
      }

      if (newVideoStream) {
        const candidateId = newVideoStream.getVideoTracks()[0]?.getSettings?.().deviceId;
        if (currentDeviceId && candidateId === currentDeviceId) {
          const cycled = await acquireByDeviceCycle();
          if (cycled) {
            newVideoStream.getTracks().forEach((t) => t.stop());
            newVideoStream = cycled;
          }
        }
      }

      const newVideoTrack = newVideoStream?.getVideoTracks()[0];
      if (!newVideoStream || !newVideoTrack) {
        newVideoStream?.getTracks().forEach((t) => t.stop());
        showToast('No secondary camera found on this device.', 'info');
        return;
      }

      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }
      }

      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((old) => {
          localStreamRef.current?.removeTrack(old);
          old.stop();
        });
        localStreamRef.current.addTrack(newVideoTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      } else {
        localStreamRef.current = newVideoStream;
        setLocalStream(newVideoStream);
      }
      setFacingMode(nextFacing);
      showToast(nextFacing === 'user' ? 'Front Camera' : 'Rear Camera', 'info');
    } catch {
      showToast('Could not switch camera on this device.', 'error');
    }
  };
  switchCameraFacingRef.current = switchCameraFacing;

  const sendFloatingHeart = () => {
    spawnFloatingHeart();
    if (socket) {
      socket.emit('direct-call-reaction', { callId: session.callId, reaction: 'heart' });
    }
  };

  const sendInCallMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inCallInput.trim();
    if (!text) return;
    setInCallMessages((prev) => [
      ...prev,
      { id: `msg-${Date.now()}`, sender: currentUserName, text, isSelf: true },
    ]);
    if (socket) {
      socket.emit('direct-call-chat', {
        callId: session.callId,
        sender: currentUserName,
        text,
      });
    }
    playMessageSentSound();
    setInCallInput('');
  };

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isActiveCallStage =
    callStatus === 'connecting' ||
    callStatus === 'connected' ||
    callStatus === 'reconnecting' ||
    callStatus === 'failed';

  const isTerminalStage =
    callStatus === 'unavailable' || callStatus === 'declined' || callStatus === 'ended';

  const showLocalPip =
    session.callType === 'video' &&
    (callStatus === 'outgoing_calling' ||
      callStatus === 'outgoing_ringing' ||
      isActiveCallStage);

  return (
    <div className="keep-dark fixed inset-0 z-[120] min-h-[100dvh] h-[100dvh] w-full bg-black/95 text-white flex items-center justify-center overflow-hidden select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <div
        ref={callStageRef}
        className="relative w-full max-w-[440px] h-full min-h-0 bg-black flex flex-col justify-between overflow-hidden shadow-2xl border-x border-white/10"
      >
      {/* Hidden dedicated audio track player so voice is ALWAYS heard clearly */}
      <audio ref={remoteAudioRef} autoPlay playsInline muted={!isSpeakerOn} className="hidden" />

      {/* Shared Compact Draggable Self-View PiP (Top side by default, movable anywhere) */}
      {showLocalPip && (
        <div
          ref={pipBoxRef}
          onPointerDown={handlePipPointerDown}
          onPointerMove={handlePipPointerMove}
          onPointerUp={handlePipPointerEnd}
          onPointerCancel={handlePipPointerEnd}
          style={
            pipPos
              ? { left: `${pipPos.x}px`, top: `${pipPos.y}px`, right: 'auto' }
              : undefined
          }
          className={`absolute z-50 w-[84px] aspect-[3/4] rounded-2xl overflow-hidden border-2 shadow-2xl bg-black touch-none select-none transition-shadow ${
            pipPos ? '' : 'top-14 right-3'
          } ${
            isDraggingPip
              ? 'border-purple-400 shadow-[0_0_24px_rgba(168,85,247,0.65)] scale-105 cursor-grabbing'
              : 'border-white/40 hover:border-purple-300/80 cursor-grab'
          }`}
          title="Drag to move your camera view anywhere"
        >
          {isCameraOff || !localStream ? (
            <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-300 text-[9px] gap-1">
              <VideoOff className="w-4 h-4 text-slate-400" />
              <span>{isCameraOff ? 'Cam Off' : 'You'}</span>
            </div>
          ) : (
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover pointer-events-none ${
                facingMode === 'user' ? '-scale-x-100' : ''
              }`}
              style={{ filter: activeCallFilter.css }}
            />
          )}
          <div className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 w-6 h-1 rounded-full bg-white/55" />
          <span className="pointer-events-none absolute bottom-1 left-1 text-[8px] font-bold text-white bg-black/65 px-1.5 py-0.5 rounded-md">
            You
          </span>
          {session.callType === 'video' && !isCameraOff && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                void switchCameraFacing();
              }}
              className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-black/70 hover:bg-purple-600 text-white flex items-center justify-center border border-white/30 cursor-pointer transition-colors"
              title="Flip Front / Rear Camera"
              aria-label="Flip Front or Rear Camera"
            >
              <FlipHorizontal className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* 1. OUTGOING CALLING / RINGING SCREEN */}
      {(callStatus === 'outgoing_calling' || callStatus === 'outgoing_ringing') && (
        <div className="relative w-full h-full flex flex-col items-center justify-between p-5 bg-gradient-to-b from-purple-950/70 via-slate-950 to-black overflow-hidden">
          {/* Ambient glow breathing behind the calling stage */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full bg-purple-600/20 blur-3xl animate-splash-glow"
          />

          <div className="relative z-10 text-center pt-7 space-y-2">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/10 border border-purple-400/35 text-[11px] font-bold uppercase tracking-wider text-purple-200 backdrop-blur-md">
              <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
                <span className="w-[3px] rounded-full bg-emerald-400 animate-call-wave-bar" />
                <span className="w-[3px] rounded-full bg-purple-300 animate-call-wave-bar-2" />
                <span className="w-[3px] rounded-full bg-pink-400 animate-call-wave-bar-3" />
              </span>
              {callStatus === 'outgoing_ringing' ? (
                <>
                  <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                  <span>Ringing ({session.callType === 'video' ? 'Video' : 'Voice'})</span>
                </>
              ) : (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-300" />
                  <span>{statusMessage || 'Calling...'}</span>
                </>
              )}
            </span>
            <h2 className="text-xl font-extrabold text-white tracking-tight">{session.partnerName}</h2>
            <span className="inline-block text-[10px] font-mono text-purple-100 bg-purple-950/85 px-2.5 py-0.5 rounded-full border border-purple-400/40">
              {session.partnerProfileId}
            </span>
            {selectedFriendRingtone?.title && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowRingtonePicker(true)}
                  className="inline-flex items-center gap-1.5 max-w-[260px] px-3 py-1 rounded-full bg-black/55 border border-purple-400/35 text-[11px] font-semibold text-purple-100 backdrop-blur-md hover:bg-black/75 cursor-pointer"
                >
                  <Music className="w-3 h-3 text-purple-300 shrink-0" />
                  <span className="truncate">{selectedFriendRingtone.title}</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative z-10 flex flex-col items-center gap-5">
            {/* Concentric smooth ripple rings radiating continuously until answered */}
            <div className="relative flex items-center justify-center w-56 h-56">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute w-32 h-32 rounded-full border-2 border-purple-400/70 bg-purple-500/10 animate-call-ring-a"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute w-32 h-32 rounded-full border-2 border-pink-400/60 bg-pink-500/10 animate-call-ring-b"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute w-32 h-32 rounded-full border-2 border-emerald-400/55 bg-emerald-500/5 animate-call-ring-c"
              />

              <div className="relative z-10 p-1 rounded-full bg-gradient-to-tr from-purple-500 via-pink-500 to-emerald-400 shadow-[0_0_42px_rgba(168,85,247,0.6)]">
                <img
                  src={session.partnerAvatar}
                  alt={session.partnerName}
                  className="w-24 h-24 rounded-full object-cover border-2 border-slate-950"
                />
                <BrandMark
                  size="sm"
                  shape="circle"
                  alt="OrioLiveCall"
                  className="!absolute -bottom-1 -right-1 z-20 !bg-[#05060f] !border-purple-400/60"
                />
              </div>
            </div>

            <div className="flex flex-col items-center gap-1 text-center px-3">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                <span>
                  {callStatus === 'outgoing_ringing' ? 'Ringing' : 'Calling'}
                </span>
                <span className="inline-flex items-center gap-1 ml-0.5" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-call-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-pink-300 animate-call-dot-2" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-call-dot-3" />
                </span>
              </div>
              <p className="text-[11px] text-slate-300 max-w-xs">
                {callStatus === 'outgoing_ringing'
                  ? 'Waiting for answer... / রিসিভ করার অপেক্ষায়...'
                  : 'Reaching user over live network... / রিং হচ্ছে...'}
              </p>
            </div>

            {mediaWarning && (
              <p className="text-[10px] text-amber-200 bg-amber-950/70 border border-amber-500/40 px-2.5 py-1 rounded-lg text-center max-w-xs">
                {mediaWarning}
              </p>
            )}
          </div>

          <div className="relative z-10 pb-7 px-4 w-full max-w-sm">
            <div className="flex items-center justify-center gap-5 px-4 py-3 rounded-3xl bg-black/60 backdrop-blur-xl border border-white/15 shadow-2xl">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRingtonePicker(true)}
                  className="w-12 h-12 rounded-full bg-purple-600/35 hover:bg-purple-600/55 border border-purple-300/40 text-white flex items-center justify-center shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  title="Choose Friend Ringtone"
                  aria-label="Choose Friend Ringtone"
                >
                  <Music className="w-5 h-5" />
                </button>
                <span className="text-[11px] text-white font-semibold">Ringtone</span>
              </div>

              {session.callType === 'video' && (
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void switchCameraFacing()}
                    className="w-12 h-12 rounded-full bg-white/20 hover:bg-white/30 border border-white/25 text-white flex items-center justify-center shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
                    title="Switch Front / Rear Camera"
                    aria-label="Switch Front or Rear Camera"
                  >
                    <FlipHorizontal className="w-5 h-5" />
                  </button>
                  <span className="text-[11px] text-white font-semibold">
                    {facingMode === 'user' ? 'Switch' : 'Front'}
                  </span>
                </div>
              )}

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleHangup}
                  className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-xl shadow-rose-600/50 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  title="Cancel Call"
                  aria-label="Cancel Call"
                >
                  <PhoneOff className="w-6 h-6" />
                </button>
                <span className="text-[11px] text-white font-semibold">End Call</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. INCOMING RINGING SCREEN */}
      {callStatus === 'incoming_ringing' && (
        <div className="w-full h-full flex flex-col items-center justify-between p-4 bg-gradient-to-b from-emerald-950/40 via-slate-950 to-black">
          <div className="text-center pt-5 space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400 animate-pulse">
              <Phone className="w-3.5 h-3.5" />
              Incoming {session.callType === 'video' ? 'Video' : 'Voice'} Call
            </span>
            <h2 className="text-xl font-extrabold text-white">{session.partnerName}</h2>
            <span className="inline-block text-[10px] font-mono text-emerald-300 bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
              {session.partnerProfileId}
            </span>
            <p className="text-[11px] text-slate-300 pt-1 px-2">
              {session.partnerName} is calling you live — Accept to talk now
            </p>
            {(session.ringtoneTitle || getSavedCustomRingtone()?.name) && (
              <div className="pt-1 flex justify-center">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100 bg-emerald-950/80 border border-emerald-400/40 px-3 py-1 rounded-full max-w-[260px]">
                  <Music className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate">
                    {session.ringtoneTitle || getSavedCustomRingtone()?.name}
                  </span>
                </span>
              </div>
            )}
          </div>

          <div className="relative flex items-center justify-center">
            <div className="w-32 h-32 rounded-full border-4 border-emerald-500/45 animate-ping absolute" />
            <div className="relative z-10">
              <img
                src={session.partnerAvatar}
                alt={session.partnerName}
                className="w-28 h-28 rounded-full object-cover border-4 border-emerald-500 shadow-2xl"
              />
              <BrandMark
                size="sm"
                shape="circle"
                pulsing={callStatus === 'incoming_ringing'}
                alt="OrioLiveCall"
                className="!absolute -bottom-1 -right-1 z-20 !bg-[#05060f] !border-emerald-400/75"
              />
            </div>
          </div>

          <div className="pb-8 flex items-center justify-center gap-12">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={handleDeclineIncoming}
                aria-label="Decline call"
                className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-xl shadow-rose-600/45 transition-all hover:scale-105 active:scale-95 cursor-pointer"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <span className="text-xs text-white font-bold">Decline</span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={handleAcceptIncoming}
                aria-label="Accept call"
                className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-500/45 transition-all hover:scale-105 active:scale-95 cursor-pointer"
              >
                <Phone className="w-6 h-6 animate-bounce" />
              </button>
              <span className="text-xs text-emerald-300 font-bold">Accept</span>
            </div>
          </div>
        </div>
      )}

      {/* 3. UNAVAILABLE / DECLINED / ENDED SCREEN */}
      {isTerminalStage && (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-b from-slate-900 via-slate-950 to-black text-center gap-3.5">
          <div className="w-14 h-14 rounded-full bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-xs">
            <h2 className="text-lg font-extrabold text-white">{session.partnerName}</h2>
            <p className="text-xs text-slate-300">{statusMessage}</p>
          </div>
          <button
            onClick={onEndCall}
            className="mt-1 px-5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white transition-all"
          >
            Close
          </button>
        </div>
      )}

      {/* 4. ACTIVE CONNECTED / CONNECTING 1:1 REAL WEBRTC CALL SCREEN */}
      {isActiveCallStage && (
        <div className="relative w-full h-full flex flex-col justify-between bg-black">
          {/* Remote Live WebRTC Video / Audio Avatar */}
          <div className="absolute inset-0 w-full h-full flex items-center justify-center overflow-hidden bg-slate-950">
            {session.callType === 'video' ? (
              <>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted={!isSpeakerOn}
                  className={`w-full h-full object-cover transition-opacity duration-300 ${
                    hasRemoteStream ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {!hasRemoteStream && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-4">
                    <img
                      src={session.partnerAvatar}
                      alt={session.partnerName}
                      className="w-20 h-20 rounded-full object-cover border-4 border-purple-500/70 shadow-2xl"
                    />
                    <div className="space-y-1">
                      <h3 className="font-bold text-base text-white">{session.partnerName}</h3>
                      <p className="text-[11px] text-slate-300 flex items-center justify-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
                        <span>{statusMessage || 'Waiting for remote video stream...'}</span>
                      </p>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center space-y-3">
                <div className="relative flex items-center justify-center">
                  {callStatus === 'connected' && (
                    <div className="w-24 h-24 rounded-full border-2 border-emerald-400/50 animate-ping absolute" />
                  )}
                  <img
                    src={session.partnerAvatar}
                    alt={session.partnerName}
                    className="w-20 h-20 rounded-full object-cover border-4 border-emerald-500 shadow-2xl relative z-10"
                  />
                </div>
                <h3 className="font-bold text-base text-white">{session.partnerName}</h3>
                <span className="text-[11px] text-emerald-300 font-mono">
                  {callStatus === 'connected' ? 'Live Voice Call Connected' : statusMessage}
                </span>
              </div>
            )}

            {/* Reconnecting / Failed Overlay */}
            {(callStatus === 'reconnecting' || callStatus === 'failed') && (
              <div className="absolute inset-0 z-20 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                {callStatus === 'reconnecting' ? (
                  <RefreshCw className="w-7 h-7 text-amber-400 animate-spin" />
                ) : (
                  <AlertCircle className="w-8 h-8 text-rose-400" />
                )}
                <h4 className="text-base font-bold text-white">
                  {callStatus === 'reconnecting' ? 'Reconnecting network...' : 'Connection Interrupted'}
                </h4>
                <p className="text-[11px] text-slate-300 max-w-xs">{statusMessage}</p>
                {callStatus === 'failed' && (
                  <button
                    onClick={handleRetryConnection}
                    className="mt-1 px-4 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Connection
                  </button>
                )}
              </div>
            )}

            {/* Browser Autoplay Audio Unlock Prompt */}
            {needsAudioUnlock && hasRemoteStream && (
              <button
                onClick={handleUnlockAudio}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shadow-xl flex items-center gap-1.5 animate-bounce whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Tap to Hear Voice
              </button>
            )}

            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/70 pointer-events-none" />
          </div>

          {/* Top Header Bar with strong dark scrim for crisp legibility over video */}
          <div className="relative z-30 px-3 py-3 bg-gradient-to-b from-black/85 via-black/55 to-transparent flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="font-extrabold text-white text-sm truncate drop-shadow">{session.partnerName}</h3>
                <span className="text-[10px] font-mono text-white bg-purple-700/85 px-2 py-0.5 rounded-full border border-purple-300/40 shrink-0">
                  {session.partnerProfileId}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-white mt-0.5">
                <span className="font-mono text-emerald-400 font-bold">{formatDuration(durationSec)}</span>
                <span>·</span>
                <span className="flex items-center gap-1 text-[10px] text-slate-200 truncate">
                  <Wifi
                    className={`w-3 h-3 shrink-0 ${
                      callStatus === 'connected'
                        ? 'text-emerald-400'
                        : callStatus === 'failed'
                        ? 'text-rose-400'
                        : 'text-amber-400'
                    }`}
                  />
                  <span className="truncate">{networkLabel}</span>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {session.callType === 'video' && (
                <button
                  onClick={() => setShowFilterDrawer(!showFilterDrawer)}
                  className={`p-1.5 rounded-full backdrop-blur-md transition-all ${
                    showFilterDrawer ? 'bg-purple-600 text-white' : 'bg-black/45 text-white hover:bg-black/65'
                  }`}
                  title="Live Call Camera Effects"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                </button>
              )}

              <button
                onClick={() => setShowChatDrawer(!showChatDrawer)}
                className={`p-1.5 rounded-full backdrop-blur-md transition-all relative ${
                  showChatDrawer ? 'bg-purple-600 text-white' : 'bg-black/45 text-white hover:bg-black/65'
                }`}
                title="In-Call Chat"
              >
                <MessageSquare className="w-4 h-4" />
                {inCallMessages.length > 0 && !showChatDrawer && (
                  <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-purple-400" />
                )}
              </button>
            </div>
          </div>

          {/* Floating Hearts Animation overlay */}
          <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
            {floatingHearts.map((heart) => (
              <div
                key={heart.id}
                style={{ left: `${heart.x}%` }}
                className="absolute bottom-20 text-2xl animate-bounce transition-all duration-1000 transform -translate-y-40 opacity-90"
              >
                ❤️
              </div>
            ))}
          </div>

          {/* Media Warning Banner */}
          {mediaWarning && (
            <div className="relative z-40 mx-2.5 mb-1.5 px-2.5 py-1 rounded-xl bg-amber-950/85 border border-amber-500/40 text-[10px] text-amber-200 text-center">
              {mediaWarning}
            </div>
          )}

          {/* Live Call Effects Drawer */}
          {showFilterDrawer && (
            <div className="relative z-40 mx-2.5 mb-1.5 p-2 rounded-xl bg-black/80 backdrop-blur-xl border border-white/20 flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-2xl">
              <span className="text-[10px] font-bold text-slate-300 uppercase shrink-0">FX:</span>
              {CALL_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setActiveCallFilter(f)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all ${
                    activeCallFilter.id === f.id
                      ? 'bg-purple-600 text-white shadow-lg'
                      : 'bg-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}

          {/* In-Call Live Chat Drawer */}
          {showChatDrawer && (
            <div className="relative z-40 mx-2.5 mb-1.5 max-h-36 p-2 rounded-xl bg-black/80 backdrop-blur-xl border border-white/20 flex flex-col justify-between shadow-2xl">
              <div className="overflow-y-auto space-y-1 max-h-20 pr-1 text-xs">
                {inCallMessages.length === 0 ? (
                  <p className="text-slate-400 text-center py-2.5 text-[10px]">
                    Send a live message to {session.partnerName}.
                  </p>
                ) : (
                  inCallMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-1.5 rounded-lg text-[10px] ${
                        m.isSelf ? 'bg-purple-600/40 text-white' : 'bg-white/10 text-white'
                      }`}
                    >
                      <strong className="text-purple-300 mr-1">{m.isSelf ? 'You' : m.sender}:</strong>
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={sendInCallMessage} className="mt-1.5 flex gap-1.5">
                <input
                  type="text"
                  value={inCallInput}
                  onChange={(e) => setInCallInput(e.target.value)}
                  placeholder="Type live message..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/20 text-[11px] text-white placeholder-slate-400 focus:outline-none"
                />
                <button type="submit" className="p-1.5 rounded-lg bg-purple-600 text-white hover:bg-purple-500 shrink-0">
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}

          {/* Bottom In-Call Controls Bar (Crisp Glass Card, Larger Mobile Tap Targets & Labels) */}
          <div className="relative z-30 px-3 pb-4 pt-2 max-w-md mx-auto w-full">
            <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-3xl bg-black/70 backdrop-blur-xl border border-white/15 shadow-2xl">
              {/* Mic / Mute */}
              <button
                type="button"
                onClick={toggleMic}
                className="flex flex-col items-center gap-1 min-w-[50px] cursor-pointer"
                title={isMuted ? 'Unmute' : 'Mute'}
              >
                <span
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all shadow-lg ${
                    isMuted ? 'bg-rose-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white'
                  }`}
                >
                  {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </span>
                <span className="text-[10px] font-semibold text-white leading-none">
                  {isMuted ? 'Unmute' : 'Mute'}
                </span>
              </button>

              {/* Camera Toggle */}
              {session.callType === 'video' ? (
                <button
                  type="button"
                  onClick={toggleCamera}
                  className="flex flex-col items-center gap-1 min-w-[50px] cursor-pointer"
                  title={isCameraOff ? 'Turn Camera On' : 'Turn Camera Off'}
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all shadow-lg ${
                      isCameraOff ? 'bg-rose-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white'
                    }`}
                  >
                    {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  </span>
                  <span className="text-[10px] font-semibold text-white leading-none">Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={toggleSpeaker}
                  className="flex flex-col items-center gap-1 min-w-[50px] cursor-pointer"
                  title={isSpeakerOn ? 'Mute Speaker' : 'Turn Speaker On'}
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all shadow-lg ${
                      !isSpeakerOn ? 'bg-amber-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white'
                    }`}
                  >
                    {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                  </span>
                  <span className="text-[10px] font-semibold text-white leading-none">Speaker</span>
                </button>
              )}

              {/* Switch Camera */}
              {session.callType === 'video' && (
                <button
                  type="button"
                  onClick={switchCameraFacing}
                  className="flex flex-col items-center gap-1 min-w-[50px] cursor-pointer"
                  title="Switch Camera"
                >
                  <span className="w-11 h-11 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-all shadow-lg">
                    <FlipHorizontal className="w-5 h-5" />
                  </span>
                  <span className="text-[10px] font-semibold text-white leading-none">Switch</span>
                </button>
              )}

              {/* Friend Ringtone / Music Picker */}
              <button
                type="button"
                onClick={() => setShowRingtonePicker(true)}
                className="flex flex-col items-center gap-1 min-w-[50px] cursor-pointer"
                title="Friend Ringtone"
              >
                <span className="w-11 h-11 rounded-full bg-purple-600/70 hover:bg-purple-500 flex items-center justify-center text-white transition-all shadow-lg">
                  <Music className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-semibold text-white leading-none">Ringtone</span>
              </button>

              {/* Heart / Reaction on wide or End Call */}
              <button
                type="button"
                onClick={sendFloatingHeart}
                className="hidden sm:flex flex-col items-center gap-1 min-w-[44px] cursor-pointer"
                title="Send Heart"
              >
                <span className="w-10 h-10 rounded-full bg-rose-500/35 hover:bg-rose-500/55 border border-rose-400/50 flex items-center justify-center text-white transition-all">
                  <Heart className="w-4 h-4 fill-rose-400 text-rose-300" />
                </span>
                <span className="text-[10px] font-semibold text-white leading-none">Love</span>
              </button>

              {/* End Call */}
              <button
                type="button"
                onClick={handleHangup}
                className="flex flex-col items-center gap-1 min-w-[56px] cursor-pointer"
                title="End Call"
              >
                <span className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-2xl shadow-rose-600/50 transition-all hover:scale-105 active:scale-95">
                  <PhoneOff className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-bold text-rose-200 leading-none">End Call</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {showRingtonePicker && (
        <FriendRingtonePickerDrawer
          targetUserId={targetRingtoneKey}
          targetName={session.partnerName}
          onClose={() => setShowRingtonePicker(false)}
          onChange={(meta) => setSelectedFriendRingtone(meta)}
          showToast={showToast}
        />
      )}
      </div>
    </div>
  );
};
