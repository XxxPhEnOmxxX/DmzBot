import { requestMessageFile, type MessageAttachmentContext } from "./AttachmentPreview";

/** true when the route refuses a copy into this chat's folder; false when it would stream; null when the probe failed for another reason. */
export async function messageFileOutsideWorkspace(
  filePath: string,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<boolean | null> {
  try {
    const response = await requestMessageFile(filePath, message, signal);
    await response.body?.cancel();
    return false;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "outside_workspace") return true;
    return null;
  }
}
