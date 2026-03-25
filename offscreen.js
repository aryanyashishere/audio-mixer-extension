const tabAudioContexts = {};
const FREQUENCIES = [32, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
let globalAudioStream = null;
let globalAudioContext = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'capture_stream') {
        startAudioProcessing(message.streamId, message.tabId)
            .then(() => sendResponse({ success: true }))
            .catch(e => sendResponse({ success: false, error: e.toString() }));
        return true;
    } else if (message.action === 'update_eq') {
        updateAllNodes(message.data);
    } else if (message.action === 'ping_offscreen') {
        sendResponse({ success: Object.keys(tabAudioContexts).length > 0 });
    } else if (message.action === 'kill_stream') {
        if (globalAudioContext && globalAudioContext.state !== 'closed') {
            globalAudioContext.close().catch(() => { });
        }
        if (globalAudioStream) {
            globalAudioStream.getTracks().forEach(track => {
                track.enabled = false;
                track.stop();
            });
        }
        globalAudioContext = null;
        globalAudioStream = null;
        window.extensionAudioStream = null;
        sendResponse({ success: true });
    }
});

function startAudioProcessing(streamId, tabId) {
    if (tabAudioContexts[tabId]) stopAudioProcessing(tabId);

    return navigator.mediaDevices.getUserMedia({
        audio: {
            mandatory: {
                chromeMediaSource: 'tab',
                chromeMediaSourceId: streamId
            }
        },
        video: false
    }).then((stream) => {

        window.extensionAudioStream = stream;
        globalAudioStream = stream;
        globalAudioContext = new AudioContext();
        const audioCtx = globalAudioContext;
        const mediaStream = globalAudioStream;
        const sourceNode = audioCtx.createMediaStreamSource(mediaStream);

        const preGain = audioCtx.createGain();
        preGain.gain.value = 1.0; // True 0dB unity gain

        // --- EQ & BASS NODES ---
        const eqNodes = FREQUENCIES.map(freq => {
            const filter = audioCtx.createBiquadFilter();
            filter.type = 'peaking'; filter.frequency.value = freq;
            filter.Q.value = 1.0; filter.gain.value = 0;
            return filter;
        });
        const bassNode = audioCtx.createBiquadFilter();
        bassNode.type = 'lowshelf'; bassNode.frequency.value = 80;
        bassNode.Q.value = 1.0; bassNode.gain.value = 0;

        // --- DUAL-BAND BASS ENGINE ---
        const xBassNode = audioCtx.createBiquadFilter();
        xBassNode.type = 'lowshelf'; xBassNode.frequency.value = 80; // AM3D Punch
        xBassNode.gain.value = 0;

        const zBassNode = audioCtx.createBiquadFilter();
        zBassNode.type = 'peaking'; zBassNode.frequency.value = 35; // Practical Rumble
        zBassNode.Q.value = 1.0; zBassNode.gain.value = 0;

        // --- Z-SURROUND ENGINE (BULLETPROOF HAAS STYLE) ---
        const zSurroundSplitter = audioCtx.createChannelSplitter(2);
        const zSurroundMerger = audioCtx.createChannelMerger(2);
        const zSurroundDelay = audioCtx.createDelay(1.0);
        zSurroundDelay.delayTime.value = 0; // Fix: OFF by default

        // --- EQ TRUE BYPASS GATE ---
        const eqBypassGain = audioCtx.createGain();
        const eqActiveGain = audioCtx.createGain();
        const postEqMix = audioCtx.createGain();
        eqBypassGain.gain.value = 1.0; // Default: Bypassing the muddy filters
        eqActiveGain.gain.value = 0.0; // Default: Filters are muted

        // --- CALIBRATED DSP (PUNCHIER) ---
        const dspNode = audioCtx.createDynamicsCompressor();
        dspNode.threshold.value = -24.0;
        dspNode.knee.value = 12.0;
        dspNode.ratio.value = 4.0;
        dspNode.attack.value = 0.003;
        dspNode.release.value = 0.100;

        const dspBypass = audioCtx.createGain();
        const dspWet = audioCtx.createGain();
        const dspMix = audioCtx.createGain();
        dspBypass.gain.value = 1.0;
        dspWet.gain.value = 0.0;

        // --- SPATIAL & REVERB NODES ---
        const reverbNode = audioCtx.createConvolver();
        reverbNode.buffer = createReverbBuffer(audioCtx);

        const dryNode = audioCtx.createGain();
        const wetNode = audioCtx.createGain();
        const reverbBus = audioCtx.createGain();
        dryNode.gain.value = 1.0;
        wetNode.gain.value = 0.0;

        const widenerSplitter = audioCtx.createChannelSplitter(2);
        const widenerMerger = audioCtx.createChannelMerger(2);
        const surroundDelay = audioCtx.createDelay();  // L -> R delay
        const surroundDelayR = audioCtx.createDelay(); // R -> L delay
        surroundDelay.delayTime.value = 0;
        surroundDelayR.delayTime.value = 0;
        const widenerWetGain = audioCtx.createGain();  // L -> R mix
        const widenerWetGainR = audioCtx.createGain(); // R -> L mix
        widenerWetGain.gain.value = 0;
        widenerWetGainR.gain.value = 0;

        // --- 🎭 MUSIC3D ALPHA ENGINE (v14.2 - EXTREME PHYSICS) ---
        preGain.gain.value = 0.72; // Optimized Headroom

        const surround71Dry = audioCtx.createGain();
        const surround71Wet = audioCtx.createGain();
        const surround71FinalMix = audioCtx.createGain();
        surround71Dry.gain.value = 1.0;
        surround71Wet.gain.value = 0.0;

        // ALPHA CROSS-PHASE WIDENER: The "Beyond-Ear" Secret
        const alphaWideL = audioCtx.createGain(); const alphaWideR = audioCtx.createGain();
        const alphaInvertL = audioCtx.createGain(); const alphaInvertR = audioCtx.createGain();
        alphaInvertL.gain.value = -0.52; alphaInvertR.gain.value = -0.52; // Aggressive Phase-Flipping

        // ALPHA SIGNATURE SHIMMER: Sparkling high-end air
        const alphaShimmerL = audioCtx.createBiquadFilter(); alphaShimmerL.type = 'highshelf'; alphaShimmerL.frequency.value = 6200; alphaShimmerL.gain.value = 5.0;
        const alphaShimmerR = audioCtx.createBiquadFilter(); alphaShimmerR.type = 'highshelf'; alphaShimmerR.frequency.value = 6200; alphaShimmerR.gain.value = 5.0;

        // ASYMMETRIC 6-TAP REFLECTIONS: Real-world room physics
        const alphaTapsL = [13, 37, 61].map(ms => { const d = audioCtx.createDelay(0.2); d.delayTime.value = ms / 1000; return d; });
        const alphaTapsR = [21, 53, 89].map(ms => { const d = audioCtx.createDelay(0.2); d.delayTime.value = ms / 1000; return d; });
        const alphaReflectL = audioCtx.createGain(); const alphaReflectR = audioCtx.createGain();
        alphaReflectL.gain.value = 0.38; alphaReflectR.gain.value = 0.38;

        // ALPHA HARMONIC EXCITER: Professional studio texture
        const alphaExciter = audioCtx.createWaveShaper();
        alphaExciter.curve = createAlphaExciterCurve();

        // ALPHA BASS CONSOLIDATION: 150Hz Solid Core
        const alphaBassLPF = audioCtx.createBiquadFilter(); alphaBassLPF.type = 'lowpass'; alphaBassLPF.frequency.value = 150;
        const alphaMonoSum = audioCtx.createGain(); alphaMonoSum.gain.value = 0.5;

        // ITD HAAS DELAYS
        const itdSL = audioCtx.createDelay(0.1); itdSL.delayTime.value = 0.002;
        const itdSR = audioCtx.createDelay(0.1); itdSR.delayTime.value = 0.004;
        const itdRL = audioCtx.createDelay(0.1); itdRL.delayTime.value = 0.008;
        const itdRR = audioCtx.createDelay(0.1); itdRR.delayTime.value = 0.012;

        // 8 Virtual Speakers (HRTF)
        const pannerFL = audioCtx.createPanner(); const pannerFR = audioCtx.createPanner();
        const pannerC = audioCtx.createPanner(); const pannerLFE = audioCtx.createPanner();
        const pannerSL = audioCtx.createPanner(); const pannerSR = audioCtx.createPanner();
        const pannerRL = audioCtx.createPanner(); const pannerRR = audioCtx.createPanner();

        [pannerFL, pannerFR, pannerC, pannerLFE, pannerSL, pannerSR, pannerRL, pannerRR].forEach(p => {
            p.panningModel = 'HRTF';
            p.distanceModel = 'inverse'; // CINEMATIC THEATRE PHYSICS
            p.refDistance = 1.0;
            p.maxDistance = 10000;
            p.rolloffFactor = 2.0; // AGGRESSIVE RECEDING (Bhai-Spec)
        });

        // Mapping: Front (±30), Center (0), Sides (±110 Wider), Rear (±150 Deep)
        pannerFL.positionX.value = -2.5; pannerFL.positionZ.value = -4;
        pannerFR.positionX.value = 2.5; pannerFR.positionZ.value = -4;
        pannerC.positionX.value = 0; pannerC.positionZ.value = -5.5;
        pannerSL.positionX.value = -9; pannerSL.positionZ.value = 1.5;
        pannerSR.positionX.value = 9; pannerSR.positionZ.value = 1.5;
        pannerRL.positionX.value = -5; pannerRL.positionZ.value = 8;
        pannerRR.positionX.value = 5; pannerRR.positionZ.value = 8;
        pannerLFE.positionY.value = -3.5;

        // Subwoofer Engine (LFE) — Dynamic Filter
        const lfeLPF = audioCtx.createBiquadFilter();
        lfeLPF.type = 'lowpass'; lfeLPF.frequency.value = 80;
        const lfeGuard = audioCtx.createBiquadFilter();
        lfeGuard.type = 'lowpass'; lfeGuard.frequency.value = 120; // Hard cutoff @ 120Hz
        const lfeGain = audioCtx.createGain();
        lfeGain.gain.value = 1.25; // +2dB clean thump

        // DYNAMIC IMMERSIVE REVERB stage
        const surroundReverb = audioCtx.createConvolver();
        surroundReverb.buffer = createStudioReverbBuffer(audioCtx);
        const surroundReverbWet = audioCtx.createGain();
        surroundReverbWet.gain.value = 0; // Starts at 0, builds with slider

        const surround71Splitter = audioCtx.createChannelSplitter(2);
        const surround71Gain = audioCtx.createGain(); // Wet Final Stage
        surround71Gain.gain.value = 0;

        // --- 🎭 BHAI-THEATRE v21.0 CINEMATIC NODES 🎭 ---
        const bassBoost = audioCtx.createBiquadFilter();
        bassBoost.type = "lowshelf"; bassBoost.frequency.value = 120; bassBoost.gain.value = 5.0; // +5dB Subwoofer Punch

        const depthFilter = audioCtx.createBiquadFilter();
        depthFilter.type = "lowpass"; depthFilter.frequency.value = 20000; // Room Muffle (Depth Link)

        const haasDelayL = audioCtx.createDelay(0.1); haasDelayL.delayTime.value = 0;
        const haasDelayR = audioCtx.createDelay(0.1); haasDelayR.delayTime.value = 0;

        // 🔥 MASTER VOLUME & SAFETY LIMITER — Golden Rule 2 🔥
        const masterVolume = audioCtx.createGain();
        masterVolume.gain.value = 1.0;

        // Specific Anti-Distortion settings as requested (Golden Rule 2)
        const masterLimiter = audioCtx.createDynamicsCompressor();
        masterLimiter.threshold.value = -24.0;
        masterLimiter.knee.value = 30.0;
        masterLimiter.ratio.value = 12.0;
        masterLimiter.attack.value = 0.003;
        masterLimiter.release.value = 0.250;




        // --- THE 100% RAW AUDIO ROUTING ---
        sourceNode.connect(preGain);

        // 1. Split the EQ Path
        preGain.connect(eqBypassGain); // The Clean Path

        let currentOut = preGain;
        eqNodes.forEach(eq => { currentOut.connect(eq); currentOut = eq; });
        currentOut.connect(bassNode);
        bassNode.connect(xBassNode);
        xBassNode.connect(zBassNode);
        // Z-Surround Routing (Bulletproof Haas Style)
        zBassNode.connect(zSurroundSplitter);

        // 1. Left Channel (Splitter Output 0 -> Merger Input 0)
        zSurroundSplitter.connect(zSurroundMerger, 0, 0);

        // 2. Right Channel (Splitter Output 1 -> Delay Input 0)
        zSurroundSplitter.connect(zSurroundDelay, 1, 0);

        // 3. Delayed Right (Delay Output 0 -> Merger Input 1)
        zSurroundDelay.connect(zSurroundMerger, 0, 1);

        zSurroundMerger.connect(eqActiveGain); // Connect to Filtered Path (Limited/Volumed)

        // 2. Merge EQ Paths
        eqBypassGain.connect(postEqMix);
        eqActiveGain.connect(postEqMix);

        // 3. DSP Path
        postEqMix.connect(dspNode);
        postEqMix.connect(dspBypass);
        dspNode.connect(dspWet);
        dspBypass.connect(dspMix);
        dspWet.connect(dspMix);

        // 4. Reverb Path
        dspMix.connect(dryNode);
        dspMix.connect(reverbNode);
        reverbNode.connect(wetNode);
        dryNode.connect(reverbBus);
        wetNode.connect(reverbBus);

        // 5. 3D Widener Path — Symmetric Haas cross-mix for perfect L/R balance
        reverbBus.connect(widenerSplitter);
        widenerSplitter.connect(widenerMerger, 0, 0); // L direct
        widenerSplitter.connect(widenerMerger, 1, 1); // R direct

        // L -> delay -> R
        widenerSplitter.connect(surroundDelay, 0);
        surroundDelay.connect(widenerWetGain);
        widenerWetGain.connect(widenerMerger, 0, 1);

        // R -> delay -> L (This BALANCES the volume)
        widenerSplitter.connect(surroundDelayR, 1);
        surroundDelayR.connect(widenerWetGainR);
        widenerWetGainR.connect(widenerMerger, 0, 0);

        // 💠 CINEMA-HALL v22.0 CROSS-MIX (WET/DRY PARALLEL) 💠
        widenerMerger.connect(surround71Dry);
        widenerMerger.connect(surround71Wet); // 💠 THE FINAL LINK (RECONNECTED) 💠

        // 💠 DYNAMIC REALISTIC 7.1 UPMIXING ENGINE (v16.0) 💠
        // 1. Extraction Stage (Fixes IndexSizeError)
        const msSplitter = audioCtx.createChannelSplitter(2);
        const msMid = audioCtx.createGain(); msMid.gain.value = 1.0;
        const msSide = audioCtx.createGain(); msSide.gain.value = 1.0;
        const SideInv = audioCtx.createGain(); SideInv.gain.value = -1;

        // --- THE CINEMATIC CHAIN (v22.0) ---
        surround71Wet.connect(bassBoost);
        bassBoost.connect(depthFilter);

        // Split Path: Dry (Spatial) + Wet (Acoustics)
        depthFilter.connect(msSplitter); // Path 1: 3D Panners (Dry)
        depthFilter.connect(surroundReverb); // Path 2: Cinema Room (Wet)
        surroundReverb.connect(surroundReverbWet);
        surroundReverbWet.connect(surround71FinalMix); // Reverb direct blend
        msSplitter.connect(msMid, 0); msSplitter.connect(msMid, 1); // Extract Mid
        msSplitter.connect(msSide, 0); msSplitter.connect(SideInv, 1); SideInv.connect(msSide); // Side

        // 2. Center & LFE (Mid Component)
        const centerAnchor = audioCtx.createDelay(0.01);
        centerAnchor.delayTime.value = 0.0005; // 0.5ms anchoring
        // --- HAAS EFFECT WIDTH ---
        msSplitter.connect(haasDelayL, 0);
        msSplitter.connect(haasDelayR, 1);

        // 3. Front Channels (Direct Component)
        haasDelayL.connect(alphaShimmerL); alphaShimmerL.connect(pannerFL);
        haasDelayR.connect(alphaShimmerR); alphaShimmerR.connect(pannerFR);

        // 4. Surround & Rear Channels (Ambient Side + Haas Delays)
        const sDL = audioCtx.createDelay(0.1); sDL.delayTime.value = 0.018;
        const sDR = audioCtx.createDelay(0.1); sDR.delayTime.value = 0.022;
        const rDL = audioCtx.createDelay(0.1); rDL.delayTime.value = 0.035;
        const rDR = audioCtx.createDelay(0.1); rDR.delayTime.value = 0.045;

        msSide.connect(sDL); sDL.connect(pannerSL);
        SideInv.connect(sDR); sDR.connect(pannerSR);
        msSide.connect(alphaInvertL); alphaInvertL.connect(rDL); rDL.connect(pannerRL);
        SideInv.connect(alphaInvertR); alphaInvertR.connect(rDR); rDR.connect(pannerRR);

        // Alpha Texture Air on Sides
        alphaShimmerL.connect(pannerSL); alphaShimmerR.connect(pannerSR);

        // 5. Final Stereo Summing (PRO STEREO STAGE)
        surround71Dry.connect(surround71FinalMix); // Reconnect the Main Dry Signal

        const panners = [pannerFL, pannerFR, pannerC, pannerLFE, pannerSL, pannerSR, pannerRL, pannerRR];
        panners.forEach(p => p.connect(surround71FinalMix));

        // Reconnect Reflector Layers for room acoustics
        alphaShimmerL.connect(alphaReflectL); alphaShimmerR.connect(alphaReflectR);
        alphaReflectL.connect(surround71FinalMix); alphaReflectR.connect(surround71FinalMix);

        // Blending Room Acoustic stage
        surround71FinalMix.connect(surroundReverb); surroundReverb.connect(surroundReverbWet);
        surroundReverbWet.connect(surround71FinalMix); // Feedback loop for roominess

        // 🎧 8D SPATIAL AUDIO ENGINE (HYPER-REALISTIC HRTF) 🎧
        const panner8D = audioCtx.createPanner();
        panner8D.panningModel = 'HRTF';
        panner8D.distanceModel = 'linear';
        panner8D.refDistance = 1;
        panner8D.maxDistance = 10000;
        panner8D.rolloffFactor = 0; // Volume controlled by airFilter8D & active8DGain

        // Air Absorption Filter: Muffles highs when source is behind (freq changes dynamically)
        const airFilter8D = audioCtx.createBiquadFilter();
        airFilter8D.type = 'lowpass';
        airFilter8D.frequency.value = 20000; // Fully open by default
        airFilter8D.Q.value = 0.5;

        // Set listener looking forward (Z-forward orientation)
        audioCtx.listener.forwardX && audioCtx.listener.forwardX.setValueAtTime(0, audioCtx.currentTime);
        audioCtx.listener.forwardY && audioCtx.listener.forwardY.setValueAtTime(0, audioCtx.currentTime);
        audioCtx.listener.forwardZ && audioCtx.listener.forwardZ.setValueAtTime(-1, audioCtx.currentTime);
        audioCtx.listener.upX && audioCtx.listener.upX.setValueAtTime(0, audioCtx.currentTime);
        audioCtx.listener.upY && audioCtx.listener.upY.setValueAtTime(1, audioCtx.currentTime);
        audioCtx.listener.upZ && audioCtx.listener.upZ.setValueAtTime(0, audioCtx.currentTime);

        const bypass8DGain = audioCtx.createGain();
        const active8DGain = audioCtx.createGain();
        bypass8DGain.gain.value = 1.0;
        active8DGain.gain.value = 0.001; // Pre-warm connection

        // Final Routing Chain leading into the safety limiter
        surround71FinalMix.connect(bypass8DGain);
        surround71FinalMix.connect(panner8D);

        panner8D.connect(airFilter8D);
        airFilter8D.connect(active8DGain);

        bypass8DGain.connect(masterVolume);
        active8DGain.connect(masterVolume);

        masterVolume.connect(masterLimiter); // Absolute end safety threshold
        masterLimiter.connect(audioCtx.destination);

        // Track state for smart bypassing
        const currentEqValues = { 'bass-boost': 0 };
        for (let i = 0; i < 10; i++) currentEqValues[`eq-${i}`] = 0;

        // tabAudioContexts[tabId] = {
        //     audioCtx, sourceNode, eqNodes, bassNode, reverbNode, dspNode, dspBypass, dspWet,
        //     mediaStream, wetNode, dryNode, surroundDelay, rearDelayL, rearDelayR,
        //     widenerWetGain, surround71Gain, eqBypassGain, eqActiveGain, currentEqValues,
        //     masterVolume // 🔥 Added Master Volume to Context 🔥
        // };


        tabAudioContexts[tabId] = {
            audioCtx, sourceNode, eqNodes, bassNode, xBassNode, zBassNode,
            reverbNode, dspNode, dspBypass, dspWet,
            mediaStream, wetNode, dryNode, surroundDelay, surroundDelayR,
            widenerWetGain, widenerWetGainR,
            // 🔥 Z-Surround Nodes (FIXED MAPPING) 🔥
            zSurroundDelay, zSurroundActive: false, zSurroundIntensity: 0,
            // v14.2 Music3D Alpha Nodes
            surround71Dry, surround71Wet, surround71FinalMix,
            surroundReverbWet,
            pannerFL, pannerFR, pannerC, pannerSL, pannerSR, pannerRL, pannerRR,
            itdSL, itdSR, itdRL, itdRR,
            alphaWideL, alphaWideR, alphaInvertL, alphaInvertR,
            pannerFL, pannerFR, pannerC, pannerLFE, pannerSL, pannerSR, pannerRL, pannerRR,
            alphaReflectL, alphaReflectR, alphaShimmerL, alphaShimmerR, alphaExciter,
            lfeGain, surround71Gain,
            // theatre nodes
            bassBoost, depthFilter, haasDelayL, haasDelayR,
            // 💠 Dynamic Spatial Parameters 💠
            surroundWidth: 1.0, surroundDepth: 5.0,
            eqBypassGain, eqActiveGain, currentEqValues,
            masterVolume, preGain,
            // 8D Audio Engine
            panner8D, airFilter8D, bypass8DGain, active8DGain,
            is8DActive: false, speed8D: 1.0, angle8D: 0, timer8D: null,
            driftAngle8D: 0,
            // 7.1 Immersion Tracking
            surround71Intensity: 0,
        };

        updateSpeakerPositions(tabAudioContexts[tabId]); // Initial Positioning
        applyInitialConfig(tabId);
    }).catch(e => { console.error("Failed to get media stream:", e); throw e; });
}

function stopAudioProcessing(tabId) { delete tabAudioContexts[tabId]; }

function updateSpeakerPositions(ctxData) {
    const depthRaw = parseFloat(ctxData.surroundDepth) || 5.0;
    const depth = depthRaw * 3.0; // 💠 3X BHAI-PHYSICS (Receding) 💠
    const widthMul = parseFloat(ctxData.surroundWidth) || 1.0; // Horizontal Spread
    const ctx = ctxData.audioCtx;
    const time = ctx.currentTime;

    // --- 💠 BHAI-PRO FINAL: LOGARITHMIC MASTERPIECE DEPTH [RESTORED] 💠 ---
    if (ctxData.depthFilter) {
        const muffleFactor = Math.min(1.0, (depth - 6) / 39);
        // Logarithmic muffle (v24.1): 20kHz -> 1kHz
        const cutoff = 20000 * Math.pow(0.5, muffleFactor * 4.3);
        ctxData.depthFilter.frequency.setTargetAtTime(cutoff, time, 0.1);
    }

    // --- 🎭 PURE CENTER-LOCK HAAS (v40.0) ---
    if (ctxData.haasDelayL && ctxData.haasDelayR) {
        const spreadFactor = Math.abs(parseFloat(ctxData.surroundWidth) || 1.0);
        const sDelay = spreadFactor * 0.00175; // Total 7.1 Spread (Max 35ms)
        const zDelay = ctxData.zSurroundActive ? ctxData.zSurroundIntensity * 0.02 : 0; // Z-Surround (Right Channel Delay)

        // v40.0 PURE CENTER-LOCK:
        // Mathematically aligning the voice (center sum) and instruments (stereo detail).
        // Total Left Delay must equal Total Right Delay (zDelay + haasR).
        // We use a symmetric spread (foundation) to ensure side info doesn't skew.
        const foundation = sDelay * 0.5;

        const targetL = zDelay + foundation;
        const targetR = foundation;

        ctxData.haasDelayL.delayTime.setTargetAtTime(targetL, time, 0.1);
        ctxData.haasDelayR.delayTime.setTargetAtTime(targetR, time, 0.1);
    }

    if (!ctxData.pannerC) return;

    // 🏛️ BHAI-PRO FINAL: PHASE-COHERENT ARC MAPPING (v25.0) 🏛️
    const spreadVal = (parseFloat(ctxData.surroundWidth) || 1.0) * 2.0; // 2.0x Sweet Spot
    const setArcPos = (p, angleDeg) => {
        if (!p) return;
        const rad = angleDeg * (Math.PI / 180);
        const x = spreadVal * Math.sin(rad);
        const z = -(depth + (spreadVal * 0.20) * (1 - Math.cos(rad))); // Flatter wrapping
        p.positionX.setTargetAtTime(x, time, 0.1);
        p.positionY.setTargetAtTime(0, time, 0.1);
        p.positionZ.setTargetAtTime(z, time, 0.1);

        // Dynamic +1.5dB Spread Compensation
        if (p.orientationX) { // Orientation node used as a proxy for master spread intensity
            // Already high intensity; maintain power
        }
    };

    setArcPos(ctxData.pannerFL, -30);
    setArcPos(ctxData.pannerFR, 30);
    setArcPos(ctxData.pannerC, 0);
    setArcPos(ctxData.pannerSL, -110);
    setArcPos(ctxData.pannerSR, 110);
    setArcPos(ctxData.pannerRL, -150);
    setArcPos(ctxData.pannerRR, 150);

    // 5. LFE: Deep Subwoofer Anchor
    ctxData.pannerLFE.positionY.setTargetAtTime(-(depth / 2.5), time, 0.1);
    ctxData.pannerLFE.positionZ.setTargetAtTime(0, time, 0.1);

    // 💠 CINEMA-HALL ACOUSTICS LINK 💠
    // 💠 BHAI-PRO MASTER: ALPHA SHIMMER & REVERB LINK [RESTORED] 💠
    if (ctxData.surroundReverbWet) {
        const intensity = ctxData.surround71Intensity || 0;
        const depthFactor = Math.min(1.0, (depth - 6) / 39);

        // 1. Dynamic Cinema Reverb
        const reverbMix = intensity * (0.35 + depthFactor * 0.40); // Max 0.75 mix
        ctxData.surroundReverbWet.gain.setTargetAtTime(reverbMix, time, 0.2);

        // 2. ALPHA SHIMMER (Surround Detail Focus)
        if (ctxData.alphaShimmerL && ctxData.alphaShimmerR) {
            const sparkleLvl = intensity * 1.5;
            ctxData.alphaShimmerL.gain.setTargetAtTime(sparkleLvl, time, 0.1);
            ctxData.alphaShimmerR.gain.setTargetAtTime(sparkleLvl, time, 0.1);
        }
    }
}

function applyInitialConfig(tabId) {
    // Intentionally left blank.
}

function updateAllNodes(data) { Object.keys(tabAudioContexts).forEach(tabId => { updateNodeForTab(tabId, data); }); }

function updateNodeForTab(tabId, data) {
    const contextData = tabAudioContexts[tabId];
    if (!contextData) return;

    // --- SMART BYPASS CHECKER ---
    // const checkEqBypass = () => {
    //     let isEqActive = false;
    //     for (let key in contextData.currentEqValues) {
    //         if (contextData.currentEqValues[key] !== 0) {
    //             isEqActive = true;
    //             break;
    //         }
    //     }
    //     if (contextData.eqActiveGain && contextData.eqBypassGain) {
    //         contextData.eqActiveGain.gain.value = isEqActive ? 1.0 : 0.0;
    //         contextData.eqBypassGain.gain.value = isEqActive ? 0.0 : 1.0;
    //     }
    // };

    // --- SMART BYPASS CHECKER ---
    // const checkEqBypass = () => {
    //     let isEqActive = false;
    //     for (let key in contextData.currentEqValues) {
    //         if (contextData.currentEqValues[key] !== 0) {
    //             isEqActive = true;
    //             break;
    //         }
    //     }
    //     if (contextData.eqActiveGain && contextData.eqBypassGain) {
    //         contextData.eqActiveGain.gain.value = isEqActive ? 1.0 : 0.0;
    //         contextData.eqBypassGain.gain.value = isEqActive ? 0.0 : 1.0;
    //     }
    // };




    // --- SMART BYPASS CHECKER WITH AUTO MAKE-UP GAIN ---
    const checkEqBypass = () => {
        let isEqActive = false;
        let totalBoost = 0;

        for (let key in contextData.currentEqValues) {
            let val = contextData.currentEqValues[key];
            if (val !== 0) {
                isEqActive = true;
            }
            if (val > 0) {
                totalBoost += val; // Check karte hain kitna boost hua hai
            }
        }

        if (contextData.eqActiveGain && contextData.eqBypassGain) {
            // 🔥 The Magic Trick: Auto Make-Up Gain 🔥
            // Normal awaz 1.0 hoti hai. Agar EQ on hai, hum usko automatically 1.3 (30% extra) kar denge.
            // Aur jitna heavy bass aap badhayenge, ye awaz ko thoda aur push karega compensation ke liye.
            let activeVol = 0.0;
            if (isEqActive) {
                // Base 30% boost + thoda extra boost based on sliders
                activeVol = 1.3 + (totalBoost * 0.02);
            }

            // setTargetAtTime se awaz bina jhatke (smoothly) change hogi
            contextData.eqActiveGain.gain.setTargetAtTime(activeVol, contextData.audioCtx.currentTime, 0.1);
            contextData.eqBypassGain.gain.setTargetAtTime(isEqActive ? 0.0 : 1.0, contextData.audioCtx.currentTime, 0.1);
        }
    };





    // 🔥 NAYA CODE: AUTO-HEADROOM (AWAIZ FATNE SE ROKNE KE LIYE) 🔥
    const adjustHeadroom = () => {
        if (!contextData.preGain) return;

        let maxBoost = 0;
        // Check karein ki Bass kitna boost hua hai
        if (contextData.currentEqValues['bass-boost'] > maxBoost) {
            maxBoost = contextData.currentEqValues['bass-boost'];
        }
        if (contextData.currentEqValues['x-bass'] > maxBoost) {
            maxBoost = contextData.currentEqValues['x-bass'];
        }
        if (contextData.currentEqValues['z-bass'] > maxBoost) {
            maxBoost = contextData.currentEqValues['z-bass'];
        }
        // Check karein ki baaki EQ bands kitne boost hue hain
        for (let i = 0; i < 10; i++) {
            if (contextData.currentEqValues[`eq-${i}`] > maxBoost) {
                maxBoost = contextData.currentEqValues[`eq-${i}`];
            }
        }

        // Agar humne kuch boost kiya hai, toh EQ se pehle volume kam karein
        if (maxBoost > 0) {
            // Decibel (dB) ko Gain mein convert karne ka formula
            // 0.85 multiplier isliye taaki volume zyada drop na ho par awaz bhi na fate
            const targetGain = Math.pow(10, -(maxBoost * 0.85) / 20);
            contextData.preGain.gain.setTargetAtTime(targetGain, contextData.audioCtx.currentTime, 0.1);
        } else {
            // Agar koi boost nahi hai, toh normal 100% volume
            contextData.preGain.gain.setTargetAtTime(1.0, contextData.audioCtx.currentTime, 0.1);
        }
    };



    const updateZSurroundEffect = (ctxData) => {
        if (!ctxData.zSurroundDelay) return;
        const delayVal = ctxData.zSurroundActive ? ctxData.zSurroundIntensity * 0.02 : 0;
        ctxData.zSurroundDelay.delayTime.setTargetAtTime(delayVal, ctxData.audioCtx.currentTime, 0.1);

        // 🔥 Trigger 7.1 Spatial Refresh to apply Mirror Balance 🔥
        if (ctxData.currentEqValues) {
            updateSpeakerPositions(ctxData);
        }
    };

    if (data.id.startsWith('eq-')) {
        const index = parseInt(data.id.split('-')[1]);
        const val = parseFloat(data.value);
        if (contextData.eqNodes[index]) contextData.eqNodes[index].gain.value = val;

        contextData.currentEqValues[data.id] = val;
        checkEqBypass();
        adjustHeadroom(); // 🔥 YAHAN ADD KAREIN 🔥

    } else if (data.id === 'bass-boost') {
        let bassGain = parseFloat(data.value);
        if (bassGain > 15) bassGain = 15;
        if (contextData.bassNode) contextData.bassNode.gain.value = bassGain;

        contextData.currentEqValues['bass-boost'] = bassGain;
        checkEqBypass();
        adjustHeadroom(); // 🔥 YAHAN ADD KAREIN 🔥

    } else if (data.id === 'x-bass') {
        let val = parseFloat(data.value);
        if (contextData.xBassNode) contextData.xBassNode.gain.value = val;
        contextData.currentEqValues['x-bass'] = val;
        checkEqBypass();
        adjustHeadroom();

    } else if (data.id === 'z-bass') {
        let val = parseFloat(data.value);
        if (contextData.zBassNode) contextData.zBassNode.gain.value = val;
        contextData.currentEqValues['z-bass'] = val;
        checkEqBypass();
        adjustHeadroom();

    } else if (data.id === 'z-surround') {
        const intensity = parseFloat(data.value); // 0.0 to 1.0 (from 0-100 UI)
        if (contextData.currentEqValues) {
            contextData.currentEqValues['z-surround'] = intensity;
        }
        contextData.zSurroundIntensity = intensity;
        updateZSurroundEffect(contextData);
        checkEqBypass();
        adjustHeadroom();

    } else if (data.id === 'z-surround-toggle') {
        const isActive = data.value;
        contextData.zSurroundActive = isActive;
        if (contextData.currentEqValues) {
            contextData.currentEqValues['z-surround-active'] = isActive ? 1 : 0;
        }
        updateZSurroundEffect(contextData);
        checkEqBypass();
        adjustHeadroom();


    } else if (data.id === '8d-toggle') {
        const isON = data.value;
        contextData.is8DActive = isON;

        contextData.active8DGain.gain.setTargetAtTime(isON ? 1.0 : 0.001, contextData.audioCtx.currentTime, 0.15);
        contextData.bypass8DGain.gain.setTargetAtTime(isON ? 0.0 : 1.0, contextData.audioCtx.currentTime, 0.15);

        if (!isON && contextData.airFilter8D) {
            contextData.airFilter8D.frequency.setTargetAtTime(20000, contextData.audioCtx.currentTime, 0.2);
        }

        // 🎧 AUTO REVERB — Room feel is the secret of pro 8D audio
        // When 8D turns ON: inject a minimum reverb of 0.35 for "far-away room" feel
        // When 8D turns OFF: restore whatever the user had before
        if (contextData.wetNode && contextData.dryNode) {
            if (isON) {
                // Save current reverb state before overriding
                contextData.pre8DWet = contextData.wetNode.gain.value;
                contextData.pre8DDry = contextData.dryNode.gain.value;
                const target8DReverb = 0.38; // Minimum reverb mix for 8D (0=dry, 1=wet)
                // Only boost if current reverb is lower than our 8D minimum
                if (contextData.pre8DWet < Math.sin(target8DReverb * Math.PI / 2)) {
                    contextData.wetNode.gain.setTargetAtTime(Math.sin(target8DReverb * Math.PI / 2), contextData.audioCtx.currentTime, 0.4);
                    contextData.dryNode.gain.setTargetAtTime(Math.cos(target8DReverb * Math.PI / 2), contextData.audioCtx.currentTime, 0.4);
                }
            } else {
                // Restore original reverb
                if (contextData.pre8DWet !== undefined) {
                    contextData.wetNode.gain.setTargetAtTime(contextData.pre8DWet, contextData.audioCtx.currentTime, 0.4);
                    contextData.dryNode.gain.setTargetAtTime(contextData.pre8DDry, contextData.audioCtx.currentTime, 0.4);
                }
            }
        }

        if (isON && !contextData.timer8D) {
            contextData.timer8D = setInterval(() => {
                if (!contextData.is8DActive) {
                    clearInterval(contextData.timer8D);
                    contextData.timer8D = null;
                    contextData.panner8D.positionX.setTargetAtTime(0, contextData.audioCtx.currentTime, 0.2);
                    contextData.panner8D.positionY.setTargetAtTime(0, contextData.audioCtx.currentTime, 0.2);
                    contextData.panner8D.positionZ.setTargetAtTime(0, contextData.audioCtx.currentTime, 0.2);
                    contextData.airFilter8D.frequency.setTargetAtTime(20000, contextData.audioCtx.currentTime, 0.3);
                    return;
                }

                // 1. Organic Speed Drift
                contextData.driftAngle8D = (contextData.driftAngle8D || 0) + 0.008;
                const driftMod = 1.0 + Math.sin(contextData.driftAngle8D) * 0.35;
                const effectiveSpeed = contextData.speed8D * driftMod;

                // 2. Wider Orbit — larger radius makes HRTF sound "outside the head" (pro 8D feel)
                const radiusX = 8.0; // Was 5.0 — wider = more immersive L-R sweep
                const radiusZ = 3.5; // Was 2.0 — deeper = clearer front-back distinction
                const x = Math.sin(contextData.angle8D) * radiusX;
                const z = Math.cos(contextData.angle8D) * radiusZ;

                // 3. Floating Elevation
                const y = Math.sin(contextData.angle8D * 0.3) * 1.2;

                contextData.panner8D.positionX.setTargetAtTime(x, contextData.audioCtx.currentTime, 0.05);
                contextData.panner8D.positionY.setTargetAtTime(y, contextData.audioCtx.currentTime, 0.07);
                contextData.panner8D.positionZ.setTargetAtTime(z, contextData.audioCtx.currentTime, 0.05);

                // 4. ✅ FIXED Air Absorption — only behind listener, sides stay CRISP
                // behindAmount = 0 at front/sides, 1 at directly behind
                const behindAmount = Math.max(0, z) / radiusZ;
                const airFreq = 20000 - behindAmount * 6000; // 20kHz sides → 14kHz behind (gentle, quality-safe)
                contextData.airFilter8D.frequency.setTargetAtTime(airFreq, contextData.audioCtx.currentTime, 0.09);

                // 5. Volume Breathing
                const breathGain = 1.0 + Math.max(0, -z / 2.0) * 0.08;
                contextData.active8DGain.gain.setTargetAtTime(breathGain, contextData.audioCtx.currentTime, 0.08);

                contextData.angle8D += effectiveSpeed * 0.02;
            }, 20);
        }

    } else if (data.id === '8d-speed-slider') {
        contextData.speed8D = parseFloat(data.value);

    } else if (data.id === 'reverb') {
        const mix = parseFloat(data.value);
        if (contextData.wetNode && contextData.dryNode) {
            contextData.wetNode.gain.value = Math.sin(mix * Math.PI / 2);
            contextData.dryNode.gain.value = Math.cos(mix * Math.PI / 2);
        }
    } else if (data.id === '3d-effect') {
        const wideness = parseFloat(data.value);
        // Prof. Depth: Different delay times on each side create a much richer 3D stage
        const delayL = wideness * 0.028; // 28ms
        const delayR = wideness * 0.018; // 18ms
        const intensity = wideness === 0 ? 0 : 0.68; // Power bump (from 0.45 to 0.68)

        if (contextData.surroundDelay) contextData.surroundDelay.delayTime.value = delayR;
        if (contextData.surroundDelayR) contextData.surroundDelayR.delayTime.value = delayL;
        if (contextData.widenerWetGain) contextData.widenerWetGain.gain.value = intensity;
        if (contextData.widenerWetGainR) contextData.widenerWetGainR.gain.value = intensity;
    } else if (data.id === 'dsp-toggle') {
        if (contextData.dspWet && contextData.dspBypass) {
            const isON = data.value === true;
            contextData.dspWet.gain.value = isON ? 1.4 : 0.0; // 1.4x Makeup gain
            contextData.dspBypass.gain.value = isON ? 0.0 : 1.0;
        }
    } else if (data.id === 'surround-71') {
        const intensity = parseFloat(data.value);
        console.log(`[Bhai-Theatre Audit] Pulse: ${intensity}`);
        contextData.surround71Intensity = intensity;

        if (contextData.surround71Wet && contextData.surround71Dry) {
            // 💠 v25.0 BHAI-PRO MASTER (60% DUCKING) [RESTORED] 💠

            // 1. DUCK THE DRY PATH (Balance @ 40% for the Definitive mix)
            const dryFloor = 1.0 - (intensity * 0.60);
            contextData.surround71Dry.gain.setTargetAtTime(dryFloor, contextData.audioCtx.currentTime, 0.15);
            contextData.surround71Wet.gain.setTargetAtTime(intensity, contextData.audioCtx.currentTime, 0.1);

            // Re-trigger spatial update to sync dynamic shimmer & 2.0x arc
            updateSpeakerPositions(contextData);
        }
    } else if (data.id === 'surround-width') {
        contextData.surroundWidth = parseFloat(data.value);
        updateSpeakerPositions(contextData);
    } else if (data.id === 'surround-depth') {
        contextData.surroundDepth = parseFloat(data.value);
        updateSpeakerPositions(contextData);
    } else if (data.id === 'master-volume') {
        if (contextData.masterVolume) {
            // Volume ko 0.0 (Mute) se 1.0 (Full) ya usse zyada set karein
            const vol = parseFloat(data.value);
            // Awaz smooth tareeke se kam/zyada karne ke liye ramp use kiya hai
            contextData.masterVolume.gain.setTargetAtTime(vol, contextData.audioCtx.currentTime, 0.05);
        }
    }
}

function createReverbBuffer(ctx) {
    // 🏛️ GLOBAL HALL IR — Lush 2.5s decay 
    const length = ctx.sampleRate * 2.5;
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    const left = impulse.getChannelData(0); const right = impulse.getChannelData(1);
    for (let i = 0; i < length; i++) {
        const n = length - i;
        const decay = Math.pow(n / length, 2.5);
        left[i] = (Math.random() * 2 - 1) * decay;
        right[i] = (Math.random() * 2 - 1) * decay * 0.98;
    }
    return impulse;
}

function createStudioReverbBuffer(ctx) {
    // 🏛️ CINEMA-HALL v22.0 VIRTUAL ROOM GENERATOR 💠
    const duration = 2.5; // 2.5 second cinema hall goonj
    const decay = 2.0;    // Natural theatre echo fade
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * duration;
    const impulse = ctx.createBuffer(2, length, sampleRate);
    const left = impulse.getChannelData(0); const right = impulse.getChannelData(1);
    for (let i = 0; i < length; i++) {
        const fade = Math.pow(1 - i / length, decay);
        left[i] = (Math.random() * 2 - 1) * fade;
        right[i] = (Math.random() * 2 - 1) * fade * 0.95;
    }
    return impulse;
}

function createAlphaExciterCurve() {
    const n_samples = 44100;
    const curve = new Float32Array(n_samples);
    for (let i = 0; i < n_samples; ++i) {
        const x = (i * 2) / n_samples - 1;
        // Harmonic excitement curve (even harmonics focus)
        curve[i] = (3 + 2) * x * 20 * (Math.PI / 180) / (Math.PI + 2 * Math.abs(x) * 20 * (Math.PI / 180));
    }
    return curve;
}