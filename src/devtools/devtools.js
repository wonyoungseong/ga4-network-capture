/**
 * DevTools entry point - creates the GA4 Capture panel
 * Based on Omnibug's approach for reliable message passing
 */
(() => {
  chrome.devtools.panels.create(
    'GA4 Capture',
    null,
    '../panel/panel.html',
    (panel) => {
      console.log('[GA4 Capture] Panel created');

      let queuedMessages = [];
      let panelWindow = null;
      let port = null;
      let isContextValid = true;

      /**
       * Check if extension context is still valid
       */
      const checkContext = () => {
        try {
          return chrome.runtime && chrome.runtime.id;
        } catch (e) {
          return false;
        }
      };

      /**
       * Connect to service worker using tabId as port name (Omnibug style)
       */
      const connectPort = () => {
        // Check if context is still valid before connecting
        if (!checkContext()) {
          console.log('[GA4 Capture] Extension context invalidated, stopping reconnect');
          isContextValid = false;
          return;
        }

        try {
          // Use tabId as port name - this is the key!
          port = chrome.runtime.connect({
            name: String(chrome.devtools.inspectedWindow.tabId)
          });

          port.onMessage.addListener((msg) => {
            if (panelWindow && panelWindow.GA4Capture) {
              panelWindow.GA4Capture.receive_message(msg);
            } else {
              // Queue messages until panel is ready
              queuedMessages.push(msg);
            }
          });

          // Auto-reconnect on disconnect (Omnibug keep-alive style)
          port.onDisconnect.addListener(() => {
            const lastError = chrome.runtime.lastError;
            console.log('[GA4 Capture] Port disconnected:', lastError?.message || 'unknown');
            port = null;

            // Only reconnect if context is still valid
            if (checkContext()) {
              setTimeout(connectPort, 1000);
            } else {
              isContextValid = false;
              console.log('[GA4 Capture] Extension context invalidated');
            }
          });
        } catch (e) {
          console.error('[GA4 Capture] Connection error:', e.message);
          isContextValid = false;
        }
      };

      // Connect immediately when panel is created
      connectPort();

      /**
       * Called when the devtools panel is first shown
       */
      panel.onShown.addListener((_window) => {
        panelWindow = _window;

        // Release queued messages
        let msg;
        while ((msg = queuedMessages.shift())) {
          if (panelWindow.GA4Capture) {
            panelWindow.GA4Capture.receive_message(msg);
          }
        }

        // Inject send_message function into panel
        if (panelWindow.GA4Capture) {
          panelWindow.GA4Capture.send_message = (...data) => {
            try {
              if (port && port.postMessage && isContextValid) {
                port.postMessage(data);
              }
            } catch (e) {
              console.error('[GA4 Capture] Send message error:', e.message);
            }
          };

          // Provide inspected tab ID to panel for recording
          panelWindow.GA4Capture.inspectedTabId = chrome.devtools.inspectedWindow.tabId;
        }
      });

      // Also handle when panel is hidden and shown again
      panel.onHidden.addListener(() => {
        // Panel hidden - messages will be queued
      });
    }
  );
})();
