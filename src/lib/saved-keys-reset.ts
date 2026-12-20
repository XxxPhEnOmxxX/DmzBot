/** Whether this app's desktop shell could not read its saved keys this launch. Only the desktop shell had keys to read,
 * so a page never has an unreadable one. */
export async function savedKeysUnreadable(): Promise<boolean> {
  return false;
}
