let creatingOffscreen;
const activeTabs = {}; 
let activeTabId = null;

async function killAudioEngine() {
    try {
        chrome.runtime.sendMessage({ action: 'kill_stream' }, () => {
             let _ = chrome.runtime.lastError; 
        });
        await new Promise(r => setTimeout(r, 300));
        const hasDoc = await chrome.offscreen.hasDocument();
        if (hasDoc) {
            await chrome.offscreen.closeDocument();
            console.log("Audio Engine Destroyed.");
        }
    } catch (e) {
        console.error("Cleanup error ignored:", e);
    }
    activeTabId = null;
    for (let key in activeTabs) {
        delete activeTabs[key];
    }
}

async function setupOffscreenDocument() {
  const hasOffscreen = await chrome.offscreen.hasDocument();
  if (hasOffscreen) return;
  if (creatingOffscreen) {
    await creatingOffscreen;
  } else {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.USER_MEDIA],
      justification: 'Capturing active tab audio for equalizer processing.'
    });
    await creatingOffscreen;
    creatingOffscreen = null;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'get_status') {
    sendResponse({ isActive: !!activeTabs[message.tabId] });
    return;
  }
  if (message.action === 'start_capture' && message.tabId) {
      const { streamId, tabId } = message;
      activeTabId = tabId;
      setupOffscreenDocument().then(() => {
          chrome.runtime.sendMessage({
              action: 'capture_stream', streamId: streamId, tabId: tabId
          }, (offscreenResp) => {
              if (chrome.runtime.lastError || !offscreenResp || !offscreenResp.success) {
                  sendResponse({ success: false, error: chrome.runtime.lastError?.message || offscreenResp?.error });
                  return;
              }
              activeTabs[tabId] = true;
              chrome.scripting.executeScript({
                  target: { tabId: tabId }, world: 'MAIN', func: injectHijack
              }).then(() => {
                  sendResponse({ success: true });
              }).catch(err => {
                  sendResponse({ success: false, error: `Hijack Error: ${err.toString()}` });
              });
          });
      }).catch(err => {
          sendResponse({ success: false, error: `Offscreen Error: ${err.toString()}` });
      });
      return true; 
  }
  if (message.action === 'turn_off') {
      killAudioEngine().then(() => {
          sendResponse({ success: true });
      });
      return true;
  }
  if (message.action === 'setSpeed' || message.action === 'setPitch') {
    chrome.tabs.query({active: true, currentWindow: true}, async (tabs) => {
        if (tabs[0] && activeTabs[tabs[0].id]) {
            await chrome.scripting.executeScript({
                target: { tabId: tabs[0].id }, world: 'MAIN', args: [message.action, message.value],
                func: (action, value) => {
                    let payload = {};
                    if (action === "setSpeed") payload.speed = value;
                    if (action === "setPitch") payload.pitch = value;
                    window.dispatchEvent(new CustomEvent('AudioMasterCommand', { detail: payload }));
                }
            });
        }
    });
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'get_status') {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const tabId = tabs[0]?.id;
          sendResponse({ 
              isActive: (tabId === activeTabId), 
              activeTabId: activeTabId,
              currentTabId: tabId
          });
      });
      return true;
  }
});

// 1. Precise Lifecycle: Refresh (F5) vs YouTube Next (SPA)
chrome.webNavigation.onCommitted.addListener((details) => {
    // details.frameId === 0 means the main document is changing.
    // Hard refreshes and new page loads trigger this, but SPAs (YouTube Next) do NOT.
    if (details.frameId === 0 && details.tabId === activeTabId) {
        console.log("Document refresh/navigation detected. Cleaning up.");
        killAudioEngine();
    }
});

// 2. Auto-Kill on actual Tab Close
chrome.tabs.onRemoved.addListener((tabId) => {
    if (activeTabId === tabId) {
        killAudioEngine();
    }
});

function injectHijack() {
    if (window.__audioMasterHijacked) return;
    window.__audioMasterOriginalRate = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
    window.__audioMasterOriginalPitch = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'preservesPitch');
    let customSpeed = 1.0;
    let customPitch = true;
    let isHijacked = false; 
    if (window.__audioMasterOriginalRate) {
        Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', {
            get: function() { return isHijacked ? customSpeed : window.__audioMasterOriginalRate.get.call(this); },
            set: function(val) {
                if (!isHijacked) { window.__audioMasterOriginalRate.set.call(this, val); } 
                else { window.__audioMasterOriginalRate.set.call(this, customSpeed); }
            }, configurable: true
        });
    }
    if (window.__audioMasterOriginalPitch) {
        Object.defineProperty(HTMLMediaElement.prototype, 'preservesPitch', {
            get: function() { return isHijacked ? customPitch : window.__audioMasterOriginalPitch.get.call(this); },
            set: function(val) {
                if (!isHijacked) { window.__audioMasterOriginalPitch.set.call(this, val); } 
                else { window.__audioMasterOriginalPitch.set.call(this, customPitch); }
            }, configurable: true
        });
    }
    window.__audioMasterListener = (e) => {
        isHijacked = true;
        if (e.detail.speed !== undefined) customSpeed = e.detail.speed;
        if (e.detail.pitch !== undefined) customPitch = e.detail.pitch;
        document.querySelectorAll('video, audio').forEach(media => {
            if (window.__audioMasterOriginalRate) window.__audioMasterOriginalRate.set.call(media, customSpeed);
            if (window.__audioMasterOriginalPitch) window.__audioMasterOriginalPitch.set.call(media, customPitch);
        });
    };
    window.addEventListener('AudioMasterCommand', window.__audioMasterListener);
    window.__audioMasterHijacked = true;
}
function injectUnHijack() {
    if (!window.__audioMasterHijacked) return;
    if (window.__audioMasterOriginalRate) { Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', window.__audioMasterOriginalRate); }
    if (window.__audioMasterOriginalPitch) { Object.defineProperty(HTMLMediaElement.prototype, 'preservesPitch', window.__audioMasterOriginalPitch); }
    if (window.__audioMasterListener) { window.removeEventListener('AudioMasterCommand', window.__audioMasterListener); }
    window.__audioMasterHijacked = false;
    delete window.__audioMasterOriginalRate;
    delete window.__audioMasterOriginalPitch;
    delete window.__audioMasterListener;
}
