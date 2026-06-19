// background.ts - Background service worker with TypeScript
import type { ExtensionMessage, FormFillerSettings, MessageResponse } from './types';
import { logError } from './helpers/errorHandler';
import { logger } from './helpers/logger';
import { isApprovedLocation } from './helpers/domainUtils';

// Declare browser API for Firefox
declare const browser: typeof chrome | undefined;

type LocaleName = 'ja' | 'en' | 'zh' | 'vi' | 'ar' | 'ko' | 'es' | 'fr' | 'de' | 'pl' | 'ru';

const localeNames: Record<LocaleName, string> = {
  ja: 'Japanese',
  en: 'English',
  zh: 'Chinese',
  vi: 'Vietnamese',
  ar: 'Arabic',
  ko: 'Korean',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pl: 'Polish',
  ru: 'Russian'
};

// Use browser API for Firefox compatibility, fallback to chrome API
const browserAPI = typeof browser !== 'undefined' ? browser : chrome;
const contentScriptFile = 'content.js';

const getSecuritySettings = async (): Promise<FormFillerSettings> => {
  const keys: (keyof FormFillerSettings)[] = [
    'approvedDomains',
    'approvedUrls',
    'requireApprovedSite'
  ];
  return await chrome.storage.local.get(keys);
};

const isTabApproved = async (tab?: chrome.tabs.Tab): Promise<boolean> => {
  if (!tab?.url) {
    return false;
  }

  try {
    const parsedUrl = new URL(tab.url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return false;
    }

    return isApprovedLocation(tab.url, parsedUrl.hostname, await getSecuritySettings());
  } catch {
    return false;
  }
};

const sendMessageToApprovedTab = async (
  tab: chrome.tabs.Tab,
  message: ExtensionMessage
): Promise<MessageResponse | undefined> => {
  if (!tab.id || !(await isTabApproved(tab))) {
    return { status: 'blocked-domain' };
  }

  try {
    return await browserAPI.tabs.sendMessage(tab.id, message);
  } catch {
    if (!chrome.scripting?.executeScript) {
      throw new Error('Content script is unavailable and scripting permission is missing.');
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: false },
      files: [contentScriptFile]
    });

    return await browserAPI.tabs.sendMessage(tab.id, message);
  }
};

// Detect Safari - Safari Web Extensions use browser namespace but behave differently
const isSafari =
  typeof browser !== 'undefined' &&
  navigator.userAgent.includes('Safari') &&
  !navigator.userAgent.includes('Chrome');

const createLocaleContextMenus = async (currentLocale?: string): Promise<void> => {
  return new Promise<void>(resolve => {
    browserAPI.contextMenus.removeAll(() => {
      // Safari doesn't support 'action' or 'browser_action' context types
      // Use 'page' context for Safari, 'action'/'browser_action' for others
      if (isSafari) {
        // For Safari, only create the editable context menu
        // Safari doesn't support action/browser_action contexts
        browserAPI.contextMenus.create({
          id: 'fill-this-field',
          title: 'Fill This Field',
          contexts: ['editable']
        });
      } else {
        // Chrome/Firefox: Use action context menus
        const contextType = (
          browserAPI.action ? 'action' : 'browser_action'
        ) as chrome.contextMenus.ContextType;

        browserAPI.contextMenus.create({
          id: 'current-locale',
          title: `Current: ${(currentLocale && localeNames[currentLocale as LocaleName]) ?? 'Japanese'} (Click icon to fill form)`,
          contexts: [contextType],
          enabled: false
        });

        browserAPI.contextMenus.create({
          id: 'separator-1',
          type: 'separator',
          contexts: [contextType]
        });

        browserAPI.contextMenus.create({
          id: 'undo-fill',
          title: 'Undo Last Fill',
          contexts: [contextType]
        });

        browserAPI.contextMenus.create({
          id: 'clear-form',
          title: 'Clear All Fields',
          contexts: [contextType]
        });

        // Add context menu for individual field filling
        browserAPI.contextMenus.create({
          id: 'fill-this-field',
          title: 'Fill This Field',
          contexts: ['editable']
        });
      }

      resolve();
    });
  });
};

// Handle context menu clicks
browserAPI.contextMenus.onClicked.addListener(
  (info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) => {
    if (!tab?.id) return;

    let messageType: string | null = null;

    if (info.menuItemId === 'undo-fill') {
      messageType = 'UNDO_FILL';
    } else if (info.menuItemId === 'clear-form') {
      messageType = 'CLEAR_FORM';
    } else if (info.menuItemId === 'fill-this-field') {
      messageType = 'FILL_SINGLE_FIELD';
    }

    if (messageType && tab.id) {
      void sendMessageToApprovedTab(tab, { type: messageType as ExtensionMessage['type'] }).catch(
        (error: Error) => {
          logError(`Context Menu: ${messageType}`, error, { tabId: tab.id });
        }
      );
    }
  }
);

browserAPI.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (!sender.tab?.id || !message?.type) {
    return false;
  }

  void sendMessageToApprovedTab(sender.tab, message)
    .then(response => sendResponse(response ?? { status: 'error' }))
    .catch((error: Error) => {
      logError('Runtime relay', error, { tabId: sender.tab?.id });
      sendResponse({ status: 'error' });
    });

  return true;
});

const handleCommandForTab = async (tab: chrome.tabs.Tab | undefined, message: ExtensionMessage) => {
  if (!tab?.id) return;

  try {
    const response = await sendMessageToApprovedTab(tab, message);
    if (response?.status === 'blocked-domain') {
      logger.warn('Form Filler blocked on an unapproved site.');
    }
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.warn('Error sending message:', err.message);
  }
};

// Listen for extension icon click
const actionAPI = browserAPI.browserAction ?? browserAPI.action;

if (actionAPI?.onClicked) {
  actionAPI.onClicked.addListener((tab: chrome.tabs.Tab) => {
    void handleCommandForTab(tab, { type: 'FILL_FORM' });
  });
}

// Listen for keyboard commands
browserAPI.commands.onCommand.addListener((command: string, tab?: chrome.tabs.Tab) => {
  void (async () => {
    if (!tab?.id) return;

    let message: ExtensionMessage;

    switch (command) {
    case 'fill_form':
      message = { type: 'FILL_FORM' };
      break;
    case 'undo_fill':
      message = { type: 'UNDO_FILL' };
      break;
    case 'clear_form':
      message = { type: 'CLEAR_FORM' };
      break;
    default:
      return;
    }

    await handleCommandForTab(tab, message);
  })();
});

// Create context menus on install
browserAPI.runtime.onInstalled.addListener(() => {
  void createLocaleContextMenus();
});
