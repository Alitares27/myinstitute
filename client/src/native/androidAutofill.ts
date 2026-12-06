import { Capacitor, registerPlugin } from '@capacitor/core';

const AndroidAutofill = registerPlugin<{ commitLogin(): Promise<void> }>('AndroidAutofill');
export async function completeLoginAutofill() {
  if (Capacitor.getPlatform() !== 'android') return;
  try { await AndroidAutofill.commitLogin(); } catch {/* Older installed apps may not have the native integration yet. */ }
}
