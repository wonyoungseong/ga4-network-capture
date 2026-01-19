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

      /**
       * Connect to service worker using tabId as port name (Omnibug style)
       */
      const connectPort = () => {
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
          console.log('[GA4 Capture] Port disconnected, reconnecting...');
          port = null;
          setTimeout(connectPort, 100);
        });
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
            if (port && port.postMessage) {
              port.postMessage(data);
            }
          };
        }
      });

      // Also handle when panel is hidden and shown again
      panel.onHidden.addListener(() => {
        // Panel hidden - messages will be queued
      });
    }
  );
})();
