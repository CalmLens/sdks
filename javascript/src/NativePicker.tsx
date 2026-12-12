import { useEffect, useMemo, useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useNativeTheme } from "./NativeTheme";
import { formatMessage, resolveMessages } from "./ui/Messages";
import { type PickedAsset, PickerApi, type PickerPage } from "./ui/picker/Api";
import type { MediaPickerOptions } from "./ui/picker/Widget";

export type CalmLensMediaPickerProps = Omit<MediaPickerOptions, "icons">;
export function CalmLensMediaPicker(props: CalmLensMediaPickerProps) {
  const {
    site,
    token,
    getToken,
    tokenUrl,
    baseUrl,
    fetch,
    accept,
    folder = "/",
    initialPage,
  } = props;
  const api = useMemo(
    () => new PickerApi({ siteId: site, token, getToken, tokenUrl, baseUrl, fetch }),
    [site, token, getToken, tokenUrl, baseUrl, fetch],
  );
  return (
    <Picker
      key={JSON.stringify([site, folder, accept, token, tokenUrl, baseUrl])}
      {...props}
      api={api}
      folder={folder}
      initialPage={initialPage}
    />
  );
}
function Picker({ api, ...props }: CalmLensMediaPickerProps & { api: PickerApi; folder: string }) {
  const m = resolveMessages(props.messages);
  const t = useNativeTheme(props.theme);
  const [query, setQuery] = useState({
    folder: props.folder,
    search: "",
    cursor: null as string | null,
    initial: !!props.initialPage,
  });
  const [page, setPage] = useState<PickerPage | undefined>(props.initialPage);
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<PickedAsset[]>([]);
  useEffect(() => {
    if (input.trim() === query.search) return;
    const timer = setTimeout(
      () => setQuery((q) => ({ ...q, search: input.trim(), cursor: null, initial: false })),
      250,
    );
    return () => clearTimeout(timer);
  }, [input, query.search]);
  useEffect(() => {
    if (query.initial) return;
    const abort = new AbortController();
    setBusy(true);
    setError(false);
    if (!query.cursor) setPage(undefined);
    api
      .list(
        { folder: query.folder, search: query.search, accept: props.accept, cursor: query.cursor },
        abort.signal,
      )
      .then(
        (next) => {
          if (abort.signal.aborted) return;
          setPage((prev) =>
            !prev || !query.cursor
              ? next
              : {
                  ...next,
                  folders: prev.folders,
                  items: [
                    ...new Map(
                      [...prev.items, ...next.items].map((item) => [item.id, item]),
                    ).values(),
                  ],
                },
          );
        },
        () => {
          if (!abort.signal.aborted) setError(true);
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false);
      });
    return () => abort.abort();
  }, [api, query, props.accept]);
  const open = (folder: string) => {
    setInput("");
    setQuery({ folder, search: "", cursor: null, initial: false });
  };
  const button = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{ padding: 10 }}
    >
      <Text style={{ color: disabled ? t.muted : t.text }}>{label}</Text>
    </Pressable>
  );
  const parts = query.folder.split("/").filter(Boolean);
  return (
    <View style={{ backgroundColor: t.background, padding: 10, gap: 8 }}>
      <TextInput
        accessibilityLabel={m.pickerSearch}
        placeholder={m.pickerSearch}
        placeholderTextColor={t.muted}
        value={input}
        onChangeText={setInput}
        style={{
          borderRadius: t.radius,
          borderColor: t.border,
          borderWidth: 1,
          padding: 10,
          color: t.text,
        }}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {button(m.pickerAllFiles, () => open("/"))}
        {parts.map((part, i) => (
          <View key={i}>{button(part, () => open(`/${parts.slice(0, i + 1).join("/")}`))}</View>
        ))}
      </View>
      <ScrollView style={{ maxHeight: 420 }}>
        {!query.search &&
          page?.folders.map((folder) => (
            <View key={folder.path}>{button(folder.name, () => open(folder.path))}</View>
          ))}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {page?.items.map((asset) => {
            const chosen = selected.some((a) => a.id === asset.id);
            const disabled =
              !chosen &&
              props.multiple &&
              props.maxSelected != null &&
              selected.length >= props.maxSelected;
            return (
              <Pressable
                key={asset.id}
                accessibilityLabel={asset.name}
                accessibilityRole="checkbox"
                aria-checked={chosen}
                aria-disabled={disabled}
                disabled={disabled}
                style={{
                  width: "46%",
                  padding: 8,
                  borderWidth: 2,
                  borderColor: chosen ? t.accent : t.border,
                  borderRadius: t.radius,
                  opacity: disabled ? 0.5 : 1,
                }}
                onPress={() => {
                  const next = chosen
                    ? selected.filter((a) => a.id !== asset.id)
                    : props.multiple
                      ? [...selected, asset]
                      : [asset];
                  setSelected(next);
                  props.onSelectionChange?.(next);
                }}
              >
                {asset.previewUrl && (
                  <Image
                    source={{ uri: asset.previewUrl }}
                    style={{ width: "100%", aspectRatio: 1 }}
                  />
                )}
                <Text style={{ color: t.text }}>
                  {chosen ? "✓ " : ""}
                  {asset.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {busy ? (
          <Text style={{ color: t.muted }}>{m.pickerLoading}</Text>
        ) : error ? (
          button(m.pickerFailed, () => setQuery({ ...query }))
        ) : page?.nextCursor ? (
          button(m.pickerLoadMore, () =>
            setQuery({ ...query, cursor: page.nextCursor, initial: false }),
          )
        ) : page && !page.items.length && !page.folders.length ? (
          <Text style={{ color: t.muted }}>{query.search ? m.pickerNoMatches : m.pickerEmpty}</Text>
        ) : null}
      </ScrollView>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          flexWrap: "wrap",
        }}
      >
        {!!selected.length && (
          <Text style={{ color: t.muted }}>
            {formatMessage(m.pickerSelectedCount, { count: String(selected.length) })}
          </Text>
        )}
        {props.onCancel && button(m.pickerCancel, props.onCancel)}
        {button(m.pickerSelect, () => props.onSelect?.(selected), !selected.length)}
      </View>
    </View>
  );
}
