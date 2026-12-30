import { backgroundUploads, uploadFromUri } from "@calmlens/react-native";
import type { UploadControllerOptions } from "@calmlens/react-native/hooks";
import { CALMLENS_ERROR_CODES, CalmLensAppClient, CalmLensError } from "calmlens/app";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import type { PickedPhoto } from "./uploads";

const uploaderId = process.env.EXPO_PUBLIC_CALMLENS_UPLOADER_ID;
export const isConfigured = !!uploaderId;
const tokenServerUrl =
  process.env.EXPO_PUBLIC_TOKEN_SERVER_URL ?? "http://127.0.0.1:6411/upload-token";

/** This app's own error codes, for a token server it can't reach or that refuses. */
const TOKEN_SERVER_UNREACHABLE = "calmsnap/token-server-unreachable";
const TOKEN_SERVER_REFUSED = "calmsnap/token-server-refused";

/** Asks your server for a single-use upload token. The API key stays on the server. */
const fetchUploadToken = async (signal?: AbortSignal): Promise<string> => {
  let response: Response;
  try {
    response = await fetch(tokenServerUrl, { method: "POST", signal });
  } catch {
    throw new CalmLensError(TOKEN_SERVER_UNREACHABLE);
  }
  if (!response.ok) {
    throw new CalmLensError(TOKEN_SERVER_REFUSED, { status: response.status });
  }
  const { token } = (await response.json()) as { token: string };
  return token;
};

/**
 * The upload queue's settings. No API key here: each upload goes through the preset with a new
 * token, which its status checks reuse. Photos are checked after they're stored, so the queue
 * checks each one until CalmLens decides, for up to a minute.
 */
export const uploadOptions: UploadControllerOptions<PickedPhoto> = {
  uploaderId,
  token: () => fetchUploadToken(),
  // Only set for a local backend. Leave it unset to use https://api.calmlens.com/v1.
  baseUrl: process.env.EXPO_PUBLIC_CALMLENS_BASE_URL || undefined,
  accept: "image/*",
  // Keep every photo this session in the queue, for the Recent list.
  multiple: true,
  maxFiles: 50,
  decisionTimeoutMs: 60_000,
};

// Native builds send the file URI directly. Expo Go needs a bounded JS fallback.
const fallbackBytes = 10 * 1024 * 1024;
if (uploaderId && backgroundUploads.isSupported) {
  const clients = new Map<string, CalmLensAppClient>();
  uploadOptions.upload = async (file, context) => {
    const token = await fetchUploadToken(context.signal);
    const options = { uploaderId, token, baseUrl: uploadOptions.baseUrl };
    const { assetId } = await uploadFromUri(options)(file, context);
    if (clients.size >= 50) clients.delete(clients.keys().next().value!);
    clients.set(assetId, new CalmLensAppClient(options));
    return { assetId, status: "pending" };
  };
  uploadOptions.checkStatus = async (assetId, { signal }) => {
    const client = clients.get(assetId);
    if (!client) throw new CalmLensError("calmsnap/session-expired");
    const { classification } = await client.assets.retrieve({ assetId }, { signal });
    if (classification.status === "failed")
      throw new CalmLensError("calmsnap/classification-failed");
    if (classification.status !== "completed") return "pending";
    const decision = classification.moderation?.decision;
    if (!classification.moderation || (decision && decision !== "pending")) clients.delete(assetId);
    return classification.moderation ? (decision ?? "pending") : undefined;
  };
} else {
  uploadOptions.maxFileSizeInBytes = fallbackBytes;
}

/**
 * Keep the URI for native uploads. Only the Expo Go fallback reads photo bytes into JS.
 */
export const pickPhoto = async (): Promise<PickedPhoto | undefined> => {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    // HEIC photos arrive as JPEG; JPEG and PNG files arrive unchanged.
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    quality: 1,
  });
  if (result.canceled) return undefined;
  const picked = result.assets[0];
  const file = new File(picked.uri);
  const type = picked.mimeType ?? "image/jpeg";
  return {
    uri: picked.uri,
    type,
    name: picked.fileName ?? `photo.${type.split("/")[1] ?? "jpg"}`,
    size: file.size || picked.fileSize || 0,
    width: picked.width,
    height: picked.height,
    pickedAt: Date.now(),
    arrayBuffer: async () => {
      if (!file.size || file.size > fallbackBytes)
        throw new CalmLensError(CALMLENS_ERROR_CODES.UPLOAD_TOO_LARGE);
      return file.arrayBuffer();
    },
  };
};

const MESSAGES: Record<string, string> = {
  [TOKEN_SERVER_UNREACHABLE]: `Couldn't reach the token server at ${tokenServerUrl}.`,
  [TOKEN_SERVER_REFUSED]: "The token server didn't return a token. Check its logs.",
  [CALMLENS_ERROR_CODES.UPLOADER_NOT_FOUND]:
    "This app's uploader doesn't exist. Check EXPO_PUBLIC_CALMLENS_UPLOADER_ID.",
  [CALMLENS_ERROR_CODES.UPLOADER_DISABLED]: "Uploads are paused right now. Try again later.",
  [CALMLENS_ERROR_CODES.CLIENT_TOKEN_REQUIRED]: "The uploader requires a token, and none was sent.",
  [CALMLENS_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE]:
    "This type of file can't be uploaded here. Choose a photo.",
  [CALMLENS_ERROR_CODES.UPLOAD_TOO_LARGE]: "This photo is too large. Choose a smaller one.",
  [CALMLENS_ERROR_CODES.UPLOADER_DAILY_LIMIT_REACHED]:
    "Today's upload limit has been reached. Try again tomorrow.",
  [CALMLENS_ERROR_CODES.UPLOADER_ORIGIN_NOT_ALLOWED]:
    "Turn on Native apps in the project settings to allow uploads from this app.",
  [CALMLENS_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED]:
    "The upload set a field that the preset controls.",
  [CALMLENS_ERROR_CODES.CLIENT_TOKEN_INVALID]:
    "The client token was rejected. Check that the token server signs for this preset with a key from the same project.",
  [CALMLENS_ERROR_CODES.CLIENT_TOKEN_EXPIRED]: "The upload took too long to start. Try again.",
  [CALMLENS_ERROR_CODES.CLIENT_TOKEN_USED]:
    "This client token was already used. Each upload needs a new one.",
  [CALMLENS_ERROR_CODES.TIMEOUT]:
    "CalmLens took too long to answer. Check your connection and try again.",
  [CALMLENS_ERROR_CODES.TRANSPORT_ERROR]: "Couldn't reach CalmLens. Check your connection.",
};

/** A message for the person using the app, for a failed upload's error code. */
export const describeError = (code: string | undefined): string =>
  (code && MESSAGES[code]) || "Something went wrong. Try again.";
