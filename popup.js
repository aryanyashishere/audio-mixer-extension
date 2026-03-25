let isExtensionActive = false;
const FREQUENCIES = [32, 62, 125, 250, 500, '1k', '2k', '4k', '8k', '16k'];

document.addEventListener('DOMContentLoaded', () => {
    const eqWrapper = document.getElementById('eq-sliders-wrapper');
    const toggleBtn = document.getElementById('toggle-capture');
    const statusText = document.getElementById('status');
    const resetEqBtn = document.getElementById('reset-eq-btn');

    // FX Sliders
    const bassBoostSlider = document.getElementById('bass-boost');
    const reverbMixSlider = document.getElementById('reverb');
    const surroundSlider = document.getElementById('3d-effect');
    const surround71Slider = document.getElementById('surround-71');
    const surroundWidthSlider = document.getElementById('surround-width');
    const surroundDepthSlider = document.getElementById('surround-depth');

    // Bass Factory Sliders
    const xBassSlider = document.getElementById('x-bass-slider');
    const zBassSlider = document.getElementById('z-bass-slider');
    const zSurroundSlider = document.getElementById('z-surround-slider');
    const zSurroundToggle = document.getElementById('z-surround-toggle');

    // Playback Controls
    const speedSlider = document.getElementById('playback-speed');
    const pitchToggle = document.getElementById('pitch-lock') || document.getElementById('pitch-lock-btn');

    // Master Volume
    const masterVolumeSlider = document.getElementById('master-volume');
    const valMasterVolume = document.getElementById('val-master-volume');
    const resetVolumeBtn = document.getElementById('reset-volume-btn');

    // 🏆 EQ Presets (v45.0 ELITE 4) 🏆
    const presetSelect = document.getElementById('eq-presets');
    const PRESETS = {
        'flat': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        'bhai-bass': [15, 12, 10, 4, 1, 0, 0, 0, 2, 4],     // Elite Bass 🔈
        'bhai-pro-master': [8, 7, 3, 0, -2, -1, 2, 5, 8, 9], // Clarity v30.0 💎
        'cinema': [10, 8, 2, -4, -6, -4, 2, 6, 10, 12],   // Cinematic Elite 🎬
        'studio': [1, 1, 0, 0, 0, 0, 0, 0, 1, 1]          // Studio Clean 🎧
    };

    // Displays
    const valBass = document.getElementById('val-bass');
    const valReverb = document.getElementById('val-reverb');
    const valSurround = document.getElementById('val-3d-effect');
    const valSurround71 = document.getElementById('val-surround-71');
    const valSurroundWidth = document.getElementById('val-surround-width');
    const valSurroundDepth = document.getElementById('val-surround-depth');
    const valSpeed = document.getElementById('val-speed');
    const valXBass = document.getElementById('val-x-bass');
    const valZBass = document.getElementById('val-z-bass');
    const valZSurround = document.getElementById('val-z-surround');

    // 1. Generate 10 sliders dynamically
    if (eqWrapper) {
        FREQUENCIES.forEach((freq, index) => {
            const col = document.createElement('div');
            col.className = 'slider-col';
            col.dataset.index = index;
            col.style.setProperty('--hue', (index * 32)); // Spectrum effect

            const slider = document.createElement('input');
            slider.type = 'range';
            slider.className = 'eq-slider';
            slider.id = `eq-${index}`;
            slider.min = '-15';
            slider.max = '15';
            slider.step = '1';
            slider.value = '0';

            const label = document.createElement('label');
            label.textContent = freq;

            col.appendChild(slider);
            col.appendChild(label);
            eqWrapper.appendChild(col);
        });
    }

    const allSliders = Array.from(document.querySelectorAll('.eq-slider'));

    // 2. Load configured state from Storage
    chrome.storage.local.get(null, (items) => {
        allSliders.forEach(slider => {
            if (items[slider.id] !== undefined) slider.value = items[slider.id];
        });
        if (bassBoostSlider && items['bass-boost'] !== undefined) {
            bassBoostSlider.value = items['bass-boost'];
            if (valBass) valBass.textContent = `${items['bass-boost']} dB`;
        }
        if (reverbMixSlider && items['reverb'] !== undefined) {
            reverbMixSlider.value = items['reverb'];
            if (valReverb) valReverb.textContent = items['reverb'];
        }
        if (surroundSlider && items['3d-effect'] !== undefined) {
            surroundSlider.value = items['3d-effect'];
            if (valSurround) valSurround.textContent = items['3d-effect'];
        }
        if (surround71Slider && items['surround-71'] !== undefined) {
            surround71Slider.value = items['surround-71'];
            if (valSurround71) valSurround71.textContent = items['surround-71'];
        }
        if (surroundWidthSlider && items['surround-width'] !== undefined) {
            surroundWidthSlider.value = items['surround-width'];
            if (valSurroundWidth) valSurroundWidth.textContent = `${items['surround-width']}x`;
        }
        if (surroundDepthSlider && items['surround-depth'] !== undefined) {
            surroundDepthSlider.value = items['surround-depth'];
            if (valSurroundDepth) valSurroundDepth.textContent = `${items['surround-depth']}m`;
        }
        if (xBassSlider && items['x-bass'] !== undefined) {
            xBassSlider.value = items['x-bass'];
            if (valXBass) valXBass.textContent = `+${items['x-bass']} dB`;
        }
        if (zBassSlider && items['z-bass'] !== undefined) {
            zBassSlider.value = items['z-bass'];
            if (valZBass) valZBass.textContent = `+${items['z-bass']} dB`;
        }
        if (zSurroundSlider && items['z-surround'] !== undefined) {
            const pct = Math.round(parseFloat(items['z-surround']) * 100);
            zSurroundSlider.value = pct;
            if (valZSurround) valZSurround.textContent = `${pct}%`;
            zSurroundSlider.style.setProperty('--val', pct + '%');
        }
        if (zSurroundToggle && items['z-surround-active'] !== undefined) {
            zSurroundToggle.checked = items['z-surround-active'];
        }
        if (speedSlider && items['playback-speed'] !== undefined) {
            speedSlider.value = items['playback-speed'];
            if (valSpeed) valSpeed.textContent = `${parseFloat(items['playback-speed']).toFixed(2)}x`;
        }
        if (pitchToggle && items['pitch-lock'] !== undefined) {
            if (pitchToggle.type === 'checkbox') {
                pitchToggle.checked = items['pitch-lock'];
            } else {
                pitchToggle.setAttribute('data-checked', items['pitch-lock']);
                if (items['pitch-lock']) {
                    pitchToggle.textContent = 'ON';
                    pitchToggle.className = 'pitch-on';
                } else {
                    pitchToggle.textContent = 'OFF';
                    pitchToggle.className = 'pitch-off';
                }
            }
        }
        if (masterVolumeSlider && items['master-volume'] !== undefined) {
            masterVolumeSlider.value = items['master-volume'];
            updateMasterVolumeUI(items['master-volume']);
        }
    });

    function updateMasterVolumeUI(value) {
        if (!valMasterVolume) return;
        valMasterVolume.textContent = `${value}%`;
        if (value > 100) {
            valMasterVolume.classList.add('boost');
        } else {
            valMasterVolume.classList.remove('boost');
        }
    }

    // 2.5 Sync with Background State
    chrome.runtime.sendMessage({ action: 'get_status' }, (response) => {
        if (response && response.isActive) {
            isExtensionActive = true;
            if (toggleBtn) toggleBtn.textContent = "Turn OFF";
            if (statusText) {
                statusText.textContent = "Status: EQ Active on this Tab";
                statusText.style.color = "#03dac6";
            }
        }
    });

    // 3. Web Audio Listeners (Gatekeeper applied)
    function onWebAudioNodeUpdate(id, value) {
        chrome.storage.local.set({ [id]: value });
        if (!isExtensionActive) return;

        let payloadValue = value;
        if (id === 'master-volume') {
            payloadValue = (parseFloat(value) / 100).toFixed(2);
        }

        chrome.runtime.sendMessage({ action: 'update_eq', data: { id, value: payloadValue } });
    }

    allSliders.forEach(slider => {
        slider.addEventListener('input', (e) => onWebAudioNodeUpdate(e.target.id, e.target.value));
    });

    if (resetEqBtn) {
        resetEqBtn.addEventListener('click', () => {
            if (presetSelect) presetSelect.value = 'flat';
            allSliders.forEach(slider => {
                slider.value = 0;
                onWebAudioNodeUpdate(slider.id, 0);
            });
        });
    }

    if (presetSelect) {
        presetSelect.addEventListener('change', (e) => {
            const presetName = e.target.value;
            if (presetName === 'custom') return;

            const values = PRESETS[presetName];
            if (values) {
                allSliders.forEach((slider, index) => {
                    const val = values[index];
                    slider.value = val;
                    onWebAudioNodeUpdate(slider.id, val);
                });
            }
        });
    }

    if (masterVolumeSlider) {
        masterVolumeSlider.addEventListener('input', (e) => {
            const val = parseInt(e.target.value);
            updateMasterVolumeUI(val);
            onWebAudioNodeUpdate('master-volume', val.toString());
        });
    }

    if (resetVolumeBtn) {
        resetVolumeBtn.addEventListener('click', () => {
            if (masterVolumeSlider) {
                masterVolumeSlider.value = 100;
                updateMasterVolumeUI(100);
                onWebAudioNodeUpdate('master-volume', "100");
            }
        });
    }

    if (bassBoostSlider) {
        bassBoostSlider.addEventListener('input', (e) => {
            if (valBass) valBass.textContent = `${e.target.value} dB`;
            let val = Math.min(15, parseFloat(e.target.value));
            onWebAudioNodeUpdate(e.target.id, val.toString());
        });
    }

    if (reverbMixSlider) {
        reverbMixSlider.addEventListener('input', (e) => {
            if (valReverb) valReverb.textContent = e.target.value;
            onWebAudioNodeUpdate(e.target.id, e.target.value);
        });
    }

    if (surroundSlider) {
        surroundSlider.addEventListener('input', (e) => {
            if (valSurround) valSurround.textContent = e.target.value;
            onWebAudioNodeUpdate(e.target.id, e.target.value);
        });
    }

    if (surround71Slider) {
        surround71Slider.addEventListener('input', (e) => {
            if (valSurround71) valSurround71.textContent = e.target.value;
            onWebAudioNodeUpdate(e.target.id, e.target.value);
        });
    }

    if (surroundWidthSlider) {
        surroundWidthSlider.addEventListener('input', (e) => {
            if (valSurroundWidth) valSurroundWidth.textContent = `${e.target.value}x`;
            onWebAudioNodeUpdate(e.target.id, e.target.value);
        });
    }

    if (surroundDepthSlider) {
        surroundDepthSlider.addEventListener('input', (e) => {
            if (valSurroundDepth) valSurroundDepth.textContent = `${e.target.value}m`;
            onWebAudioNodeUpdate(e.target.id, e.target.value);
        });
    }

    if (xBassSlider) {
        xBassSlider.addEventListener('input', (e) => {
            const val = e.target.value;
            if (valXBass) valXBass.textContent = `+${val} dB`;
            onWebAudioNodeUpdate('x-bass', parseFloat(val));
        });
    }

    if (zBassSlider) {
        zBassSlider.addEventListener('input', (e) => {
            const val = e.target.value;
            if (valZBass) valZBass.textContent = `+${val} dB`;
            onWebAudioNodeUpdate('z-bass', parseFloat(val));
        });
    }

    if (zSurroundSlider) {
        zSurroundSlider.addEventListener('input', (e) => {
            const val = e.target.value;
            if (valZSurround) valZSurround.textContent = `${val}%`;
            onWebAudioNodeUpdate('z-surround', parseFloat(val) / 100);
        });
    }

    if (zSurroundToggle) {
        zSurroundToggle.addEventListener('change', (e) => {
            const isActive = e.target.checked;
            chrome.storage.local.set({ 'z-surround-active': isActive });
            chrome.runtime.sendMessage({ action: 'update_eq', data: { id: 'z-surround-toggle', value: isActive } });
        });
    }

    // 8D Spatial Audio Controls
    const toggle8D = document.getElementById('8d-toggle');
    const speedSlider8D = document.getElementById('8d-speed-slider');
    const val8DSpeed = document.getElementById('val-8d-speed');

    if (toggle8D) {
        chrome.storage.local.get(['8d-active'], (items) => {
            if (items['8d-active'] !== undefined) toggle8D.checked = items['8d-active'];
        });
        toggle8D.addEventListener('change', (e) => {
            const isON = e.target.checked;
            chrome.storage.local.set({ '8d-active': isON });
            if (isExtensionActive) {
                chrome.runtime.sendMessage({ action: 'update_eq', data: { id: '8d-toggle', value: isON } });
            }
        });
    }

    if (speedSlider8D) {
        chrome.storage.local.get(['8d-speed'], (items) => {
            if (items['8d-speed'] !== undefined) {
                speedSlider8D.value = items['8d-speed'];
                if (val8DSpeed) val8DSpeed.textContent = `${parseFloat(items['8d-speed']).toFixed(1)}x`;
            }
        });
        speedSlider8D.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value).toFixed(1);
            if (val8DSpeed) val8DSpeed.textContent = `${val}x`;
            chrome.storage.local.set({ '8d-speed': e.target.value });
            if (isExtensionActive) {
                chrome.runtime.sendMessage({ action: 'update_eq', data: { id: '8d-speed-slider', value: e.target.value } });
            }
        });
    }

    const dspToggleBtn = document.getElementById('dsp-toggle');
    if (dspToggleBtn) {
        chrome.storage.local.get(['dsp-active'], (items) => {
            const isDspActive = items['dsp-active'] || false;
            updateDspBtn(isDspActive);
            if (isExtensionActive) {
                chrome.runtime.sendMessage({ action: 'update_eq', data: { id: 'dsp-toggle', value: isDspActive } });
            }
        });

        dspToggleBtn.addEventListener('click', () => {
            const newState = !(dspToggleBtn.getAttribute('data-active') === 'true');
            chrome.storage.local.set({ 'dsp-active': newState });
            updateDspBtn(newState);
            if (isExtensionActive) {
                chrome.runtime.sendMessage({ action: 'update_eq', data: { id: 'dsp-toggle', value: newState } });
            }
        });

        function updateDspBtn(isActive) {
            dspToggleBtn.setAttribute('data-active', isActive);
            dspToggleBtn.textContent = isActive ? 'DSP: ON' : 'DSP: OFF';
            dspToggleBtn.style.backgroundColor = isActive ? '#03dac6' : '#333';
            dspToggleBtn.style.color = isActive ? '#000' : '#fff';
        }
    }

    // =========================================================================
    // 5. Playback Controls via MAIN world injection (Gatekeeper applied)
    // =========================================================================

    // 1. Pitch Toggle Listener
    if (pitchToggle) {
        const eventName = pitchToggle.type === 'checkbox' ? 'change' : 'click';

        pitchToggle.addEventListener(eventName, (e) => {
            let keepPitch;
            if (pitchToggle.type === 'checkbox') {
                keepPitch = e.target.checked;
            } else {
                const isChecked = pitchToggle.getAttribute('data-checked') === 'true';
                keepPitch = !isChecked;
                pitchToggle.setAttribute('data-checked', keepPitch);
                pitchToggle.textContent = keepPitch ? 'ON' : 'OFF';
                pitchToggle.className = keepPitch ? 'pitch-on' : 'pitch-off';
            }

            chrome.storage.local.set({ 'pitch-lock': keepPitch });

            if (!isExtensionActive) return; // Master Gatekeeper

            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]) {
                    chrome.scripting.executeScript({
                        target: { tabId: tabs[0].id },
                        world: 'MAIN',
                        func: (preserve) => {
                            window.audioMasterIsActive = true;
                            window.audioMasterKeepPitch = preserve;

                            const mediaElements = document.querySelectorAll('video, audio');
                            mediaElements.forEach(media => {
                                media.preservesPitch = preserve;
                                if (media.mozPreservesPitch !== undefined) media.mozPreservesPitch = preserve;
                                if (media.webkitPreservesPitch !== undefined) media.webkitPreservesPitch = preserve;
                            });
                        },
                        args: [keepPitch]
                    });
                }
            });
        });
    }

    // 2. Speed Slider Listener
    if (speedSlider) {
        speedSlider.addEventListener('input', (e) => {
            const newSpeed = parseFloat(e.target.value);
            if (valSpeed) valSpeed.textContent = `${newSpeed.toFixed(2)}x`;

            chrome.storage.local.set({ 'playback-speed': newSpeed });

            if (!isExtensionActive) return; // Master Gatekeeper

            let currentKeepPitch = true;
            if (pitchToggle) {
                currentKeepPitch = pitchToggle.type === 'checkbox' ? pitchToggle.checked : (pitchToggle.getAttribute('data-checked') === 'true');
            }

            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]) {
                    chrome.scripting.executeScript({
                        target: { tabId: tabs[0].id },
                        world: 'MAIN',
                        func: (targetSpeed, preservePitch) => {
                            window.audioMasterIsActive = true;
                            window.audioMasterTargetSpeed = targetSpeed;
                            window.audioMasterKeepPitch = preservePitch;

                            const forceApply = () => {
                                if (!window.audioMasterIsActive) return;
                                const mediaElements = document.querySelectorAll('video, audio');
                                mediaElements.forEach(media => {
                                    if (media.playbackRate !== window.audioMasterTargetSpeed) {
                                        media.playbackRate = window.audioMasterTargetSpeed;
                                    }
                                    media.preservesPitch = window.audioMasterKeepPitch;
                                    if (media.mozPreservesPitch !== undefined) media.mozPreservesPitch = window.audioMasterKeepPitch;
                                    if (media.webkitPreservesPitch !== undefined) media.webkitPreservesPitch = window.audioMasterKeepPitch;
                                });
                            };

                            forceApply();

                            if (!window.audioMasterSpeedEnforcerAttached) {
                                window.audioMasterSpeedEnforcerAttached = true;

                                document.addEventListener('ratechange', (event) => {
                                    if (!window.audioMasterIsActive) return;
                                    if (event.target && (event.target.tagName === 'VIDEO' || event.target.tagName === 'AUDIO')) {
                                        if (event.target.playbackRate !== window.audioMasterTargetSpeed) {
                                            event.target.playbackRate = window.audioMasterTargetSpeed;
                                        }
                                        event.target.preservesPitch = window.audioMasterKeepPitch;
                                    }
                                }, true);

                                document.addEventListener('loadeddata', forceApply, true);
                                document.addEventListener('play', forceApply, true);
                                document.addEventListener('yt-navigate-finish', forceApply, true);
                            }
                        },
                        args: [newSpeed, currentKeepPitch]
                    });
                }
            });
        });
    }

    // =========================================================================
    // 6. On-Demand Capture and Hijack Logic
    // =========================================================================
    if (toggleBtn) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs.length === 0) return;
            const tabId = tabs[0].id;

            // 1. Initial State Check
            chrome.runtime.sendMessage({ action: 'get_status', tabId: tabId }, (response) => {
                const isActive = response && response.isActive;
                isExtensionActive = isActive; // Initialize state on load

                toggleBtn.textContent = isActive ? "Turn OFF" : "Turn ON";
                toggleBtn.disabled = false;
                if (statusText) {
                    statusText.textContent = isActive ? "Status: EQ Active on this Tab" : "Status: Inactive";
                    statusText.style.color = isActive ? "#03dac6" : "inherit";
                }
            });

            // 2. Click Handler with Master Gatekeeper Lifecycle
            toggleBtn.addEventListener('click', () => {
                const isCurrentlyOn = isExtensionActive || toggleBtn.textContent.includes('OFF');

                if (isCurrentlyOn) {
                    // --- THE TURN OFF SEQUENCE ---
                    isExtensionActive = false; // Immediate local state kill
                    toggleBtn.textContent = 'Turn ON';
                    toggleBtn.classList.remove('active'); // Update to match your inactive CSS class
                    toggleBtn.disabled = false; // Important to re-enable
                    if (statusText) {
                        statusText.textContent = "Status: Inactive";
                        statusText.style.color = "inherit";
                    }

                    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                        if (tabs[0]) {
                            // 1. Reset MAIN world speed/pitch immediately
                            chrome.scripting.executeScript({
                                target: { tabId: tabs[0].id },
                                world: 'MAIN',
                                func: () => {
                                    window.audioMasterIsActive = false;
                                    const mediaElements = document.querySelectorAll('video, audio');
                                    mediaElements.forEach(media => {
                                        media.playbackRate = 1.0;
                                        media.preservesPitch = true;
                                        if (media.mozPreservesPitch !== undefined) media.mozPreservesPitch = true;
                                        if (media.webkitPreservesPitch !== undefined) media.webkitPreservesPitch = true;
                                    });
                                }
                            }).catch(err => console.log('Cleanup script error (ignored):', err));
                        }
                    });

                    // 2. Send the nuke command to background
                    chrome.runtime.sendMessage({ action: 'turn_off' });

                } else {
                    // --- THE TURN ON SEQUENCE ---
                    // Prevent double-capture if already active
                    if (isExtensionActive) {
                        if (statusText) statusText.textContent = "Status: Already Active.";
                        return;
                    }

                    toggleBtn.disabled = true;
                    if (statusText) statusText.textContent = "Status: Capturing Audio Stream...";

                    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
                        if (chrome.runtime.lastError || !streamId) {
                            if (statusText) {
                                statusText.textContent = `Status: Capture Failed (${chrome.runtime.lastError?.message || 'Unknown'})`;
                                // Special case: If it's already captured, sync UI instead of failing
                                if (chrome.runtime.lastError?.message?.includes("active stream")) {
                                    isExtensionActive = true;
                                    toggleBtn.textContent = "Turn OFF";
                                    statusText.textContent = "Status: Recovered Active Session";
                                    statusText.style.color = "#03dac6";
                                }
                            }
                            toggleBtn.disabled = false;
                            return;
                        }

                        if (statusText) statusText.textContent = "Status: Setting up Audio Engine...";

                        chrome.runtime.sendMessage({
                            action: 'start_capture',
                            streamId: streamId,
                            tabId: tabId
                        }, (response) => {
                            toggleBtn.disabled = false;

                            if (response && response.success) {
                                isExtensionActive = true; // Gatekeeper is now open
                                toggleBtn.textContent = "Turn OFF";
                                if (statusText) {
                                    statusText.textContent = "Status: EQ Active on this Tab";
                                    statusText.style.color = "#03dac6";
                                }

                                // Apply current speed and pitch state over
                                if (speedSlider) {
                                    speedSlider.dispatchEvent(new Event('input'));
                                } else if (pitchToggle) {
                                    const eventName = pitchToggle.type === 'checkbox' ? 'change' : 'click';
                                    pitchToggle.dispatchEvent(new Event(eventName));
                                }

                                // Send current EQ configurations over
                                allSliders.forEach(slider => {
                                    onWebAudioNodeUpdate(slider.id, slider.value);
                                });
                                if (bassBoostSlider) onWebAudioNodeUpdate('bass-boost', bassBoostSlider.value);
                                if (reverbMixSlider) onWebAudioNodeUpdate('reverb', reverbMixSlider.value);
                                if (surroundSlider) onWebAudioNodeUpdate('3d-effect', surroundSlider.value);
                                if (surround71Slider) onWebAudioNodeUpdate('surround-71', surround71Slider.value);
                                if (surroundWidthSlider) onWebAudioNodeUpdate('surround-width', surroundWidthSlider.value);
                                if (surroundDepthSlider) onWebAudioNodeUpdate('surround-depth', surroundDepthSlider.value);
                                if (xBassSlider) onWebAudioNodeUpdate('x-bass', xBassSlider.value);
                                if (zBassSlider) onWebAudioNodeUpdate('z-bass', zBassSlider.value);
                                if (zSurroundSlider) onWebAudioNodeUpdate('z-surround', parseFloat(zSurroundSlider.value) / 100);
                                if (zSurroundToggle) chrome.runtime.sendMessage({ action: 'update_eq', data: { id: 'z-surround-toggle', value: zSurroundToggle.checked } });

                                // Sync DSP state so engine doesn't apply compressor when UI says OFF
                                const dspBtn = document.getElementById('dsp-toggle');
                                if (dspBtn) {
                                    const isDspActive = dspBtn.getAttribute('data-active') === 'true';
                                    chrome.runtime.sendMessage({ action: 'update_eq', data: { id: 'dsp-toggle', value: isDspActive } });
                                }

                            } else {
                                if (statusText) statusText.textContent = `Status: Engine Failed (${response?.error || 'Unknown error'})`;
                                toggleBtn.textContent = "Turn ON";
                            }
                        });
                    });
                }
            });
        });
    }
});
