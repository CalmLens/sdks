import { type ReactNode, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { type CalmLensTheme, resolveTheme } from "./ui/Theme";
import { parseSpreadsheetText } from "./ui/viewers/Spreadsheet";
import { resolveViewerMessages, type ViewerMessages } from "./ui/viewers/ViewerMessages";

interface ViewerProps {
  theme?: Partial<CalmLensTheme>;
  messages?: Partial<ViewerMessages>;
}
export function CalmLensTextViewer({ text, theme }: ViewerProps & { text: string }) {
  const t = resolveTheme(theme);
  return (
    <ScrollView style={{ maxHeight: 440, backgroundColor: t.background }}>
      <Text selectable style={{ padding: 12, color: t.text }}>
        {text}
      </Text>
    </ScrollView>
  );
}
export function CalmLensSpreadsheetViewer({
  text,
  pageSize = 50,
  theme,
  messages,
}: ViewerProps & { text: string; pageSize?: number }) {
  const sheets = useMemo(() => parseSpreadsheetText(text), [text]);
  const t = resolveTheme(theme);
  const m = resolveViewerMessages(messages);
  const [index, select] = useState(0);
  const [page, setPage] = useState(0);
  const sheet = sheets[index] ?? sheets[0];
  if (!sheet) return null;
  const size = Math.max(1, Math.floor(pageSize));
  const start = Math.min(
    page * size,
    Math.max(0, Math.floor((sheet.rows.length - 1) / size) * size),
  );
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={action}>
      <Text style={{ padding: 10, color: disabled ? t.muted : t.text }}>{label}</Text>
    </Pressable>
  );
  const cell = (value: string) => (
    <Text
      role="cell"
      selectable
      style={{
        width: 140,
        padding: 6,
        borderWidth: 0.5,
        borderColor: t.border,
        color: t.text,
      }}
    >
      {value}
    </Text>
  );
  return (
    <View style={{ backgroundColor: t.background }}>
      <ScrollView horizontal>
        {sheets.map((s, i) => (
          <View key={i}>
            {button(
              s.name || String(i + 1),
              () => {
                select(i);
                setPage(0);
              },
              s === sheet,
            )}
          </View>
        ))}
      </ScrollView>
      <ScrollView horizontal>
        <ScrollView style={{ maxHeight: 360 }} nestedScrollEnabled>
          <View style={{ flexDirection: "row" }}>
            {cell("")}
            {sheet.columns.map((c) => (
              <View key={c.column}>{cell(c.columnName)}</View>
            ))}
          </View>
          {sheet.rows.slice(start, start + size).map((row) => (
            <View key={row.number} style={{ flexDirection: "row" }}>
              {cell(String(row.number))}
              {sheet.columns.map((c) => (
                <View key={c.column}>
                  {cell(row.cells.find((v) => v.column === c.column)?.text ?? "")}
                </View>
              ))}
            </View>
          ))}
          {sheet.notes.map((n, i) => (
            <Text key={i} style={{ color: t.text }}>
              {n}
            </Text>
          ))}
        </ScrollView>
      </ScrollView>
      {sheet.rows.length > size && (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {button(m.previousRows, () => setPage(start / size - 1), start === 0)}
          {button(m.nextRows, () => setPage(start / size + 1), start + size >= sheet.rows.length)}
        </View>
      )}
    </View>
  );
}
export type DocumentRenderer = (source: { src: string; initialPage: number }) => ReactNode;
export function CalmLensDocumentViewer({
  src,
  initialPage = 1,
  renderDocument,
  messages,
  theme,
}: ViewerProps & { src: string; initialPage?: number; renderDocument?: DocumentRenderer }) {
  return renderDocument ? (
    renderDocument({ src, initialPage })
  ) : (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(src)}>
      <Text style={{ color: resolveTheme(theme).text }}>
        {resolveViewerMessages(messages).openDocument}
      </Text>
    </Pressable>
  );
}
