// The CalmLens uploader, media picker and asset views in an Expo app, with the comment thread when
// the app runs against a real project. Without EXPO_PUBLIC_CALMLENS_PROJECT_ID it runs against the
// examples' local demo server (examples/native-app-server).
import {
  CalmLensAsset,
  CalmLensComments,
  CalmLensMediaPicker,
  CalmLensUploader,
  type PickedAsset,
} from "@calmlens/react-native";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

// The iOS simulator reaches the demo server on this computer at localhost; the Android emulator at
// 10.0.2.2.
const demoServer =
  process.env.EXPO_PUBLIC_CALMLENS_DEMO_SERVER ??
  (Platform.OS === "android" ? "http://10.0.2.2:6480" : "http://localhost:6480");
const liveProject = process.env.EXPO_PUBLIC_CALMLENS_PROJECT_ID;

const config = liveProject
  ? {
      demo: false,
      projectId: liveProject,
      uploaderId: process.env.EXPO_PUBLIC_CALMLENS_UPLOADER_ID ?? "",
      thread: process.env.EXPO_PUBLIC_CALMLENS_THREAD ?? "native-example",
      tokenUrl: process.env.EXPO_PUBLIC_CALMLENS_TOKEN_URL ?? "",
      baseUrl: undefined,
      cdnBaseUrl: undefined,
      assetUrl: process.env.EXPO_PUBLIC_CALMLENS_ASSET_URL,
    }
  : {
      demo: true,
      projectId: "proj_demo",
      uploaderId: "upl_demo",
      thread: "native-example",
      tokenUrl: `${demoServer}/tokens`,
      baseUrl: `${demoServer}/v1`,
      cdnBaseUrl: `${demoServer}/cdn/v1`,
      assetUrl: `${demoServer}/cdn/v1/assets/proj_demo/asset_demo002`,
    };

/**
 * A token your server signed for the signed-in user: `GET <tokenUrl>/commenter`, `/upload` or
 * `/picker`, answering `{ "token": "…" }`. Never sign tokens in the app: that needs your API key.
 */
const fetchToken = async (kind: string): Promise<string> => {
  const response = await fetch(`${config.tokenUrl.replace(/\/$/, "")}/${kind}`);
  if (!response.ok) throw new Error(`The token server answered ${response.status}`);
  return ((await response.json()) as { token: string }).token;
};

type Tab = "upload" | "library" | "comments";

export default function App() {
  const [tab, setTab] = useState<Tab>("upload");
  const tabs: [Tab, string][] = [
    ["upload", "Upload"],
    ["library", "Library"],
    ...(config.demo ? [] : ([["comments", "Comments"]] as [Tab, string][])),
  ];
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar style="auto" />
        <View style={styles.body}>
          {tab === "upload" && <Uploads />}
          {tab === "library" && <Library />}
          {tab === "comments" && <Comments />}
        </View>
        <View style={styles.tabs} accessibilityRole="tablist">
          {tabs.map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
              onPress={() => setTab(key)}
              style={styles.tab}
            >
              <Text style={[styles.tabLabel, tab === key && styles.tabSelected]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** The uploader: each file's progress and decision. */
function Uploads() {
  return (
    <ScrollView>
      <Text style={styles.title}>Upload</Text>
      <CalmLensUploader
        uploaderId={config.uploaderId}
        uploadTokens={() => fetchToken("upload")}
        multiple
        accept={["image/*", "video/*", "application/pdf"]}
        baseUrl={config.baseUrl}
        cdnBaseUrl={config.cdnBaseUrl}
      />
      {config.demo && (
        <Text style={styles.note}>
          Uploads go to the demo server's Uploads folder, so the Library tab lists them too.
        </Text>
      )}
    </ScrollView>
  );
}

/** The media picker in a sheet, and the assets chosen with it shown with the asset view. */
function Library() {
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<PickedAsset[]>([]);
  return (
    <ScrollView contentContainerStyle={styles.library}>
      <Text style={styles.title}>Library</Text>
      <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={styles.button}>
        <Text style={styles.buttonLabel}>Choose from the library</Text>
      </Pressable>
      {chosen.length === 0 && config.assetUrl && (
        <CalmLensAsset src={config.assetUrl} style={styles.asset} />
      )}
      {chosen.map((asset) => (
        <View key={asset.id}>
          <CalmLensAsset src={asset.url} alt={asset.altText ?? undefined} style={styles.asset} />
          <Text style={styles.note}>{asset.name}</Text>
        </View>
      ))}
      <Modal
        visible={picking}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setPicking(false)}
      >
        {/* The sheet fills the screen on Android, so keep the picker clear of the system bars. */}
        <SafeAreaView style={styles.picker}>
          <CalmLensMediaPicker
            projectId={config.projectId}
            pickerTokens={() => fetchToken("picker")}
            multiple
            maxSelected={4}
            // New photos and files upload through the uploader, and the picker chooses them once they're allowed.
            uploaderId={config.uploaderId}
            uploadTokens={() => fetchToken("upload")}
            baseUrl={config.baseUrl}
            cdnBaseUrl={config.cdnBaseUrl}
            onSelect={(assets) => {
              setChosen(assets);
              setPicking(false);
            }}
            onCancel={() => setPicking(false)}
            style={styles.picker}
          />
        </SafeAreaView>
      </Modal>
    </ScrollView>
  );
}

/** A comment thread, signed in when your server signs a commenter token. */
function Comments() {
  return (
    <ScrollView>
      <CalmLensComments
        projectId={config.projectId}
        thread={config.thread}
        commenterToken={() => fetchToken("commenter").catch(() => null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  title: { fontSize: 28, fontWeight: "700", paddingHorizontal: 16, paddingTop: 16 },
  note: { fontSize: 13, opacity: 0.7, paddingHorizontal: 16, paddingTop: 4 },
  library: { gap: 16, paddingBottom: 24 },
  button: {
    marginHorizontal: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: "#635bff",
    alignItems: "center",
  },
  buttonLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  asset: { height: 240, marginHorizontal: 16 },
  picker: { flex: 1 },
  tabs: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderColor: "#ccc" },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12 },
  tabLabel: { fontSize: 15, opacity: 0.6 },
  tabSelected: { opacity: 1, fontWeight: "700", color: "#635bff" },
});
