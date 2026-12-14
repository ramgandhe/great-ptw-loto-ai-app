import { useState } from "react";
import { Image, Modal, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/providers/theme-provider";

export type EvidenceFile = {
  uri: string;
  name: string;
  type: string;
};

export function EvidenceActions({
  disabled = false,
  fileName,
  onPick,
  onClear,
}: {
  disabled?: boolean;
  fileName?: string | null;
  onPick: (file: EvidenceFile) => void;
  onClear?: () => void;
}) {
  const { tokens } = useTheme();
  const [preview, setPreview] = useState<EvidenceFile | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  async function openCamera() {
    setCameraError(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setCameraError("Allow camera access in the phone's settings to take evidence photos.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8, allowsEditing: false });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setPreview({
      uri: asset.uri,
      name: asset.fileName ?? `evidence-${Date.now()}.jpg`,
      type: asset.mimeType ?? "image/jpeg",
    });
  }

  async function chooseFile() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ["image/*", "application/pdf"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    onPick({
      uri: asset.uri,
      name: asset.name,
      type: asset.mimeType ?? "application/octet-stream",
    });
  }

  return (
    <View style={{ gap: tokens.space[2] }}>
      {fileName ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.space[2] }}>
          <AppText variant="caption" style={{ flex: 1 }}>{fileName}</AppText>
          {onClear ? <Button label="Remove" variant="ghost" size="sm" disabled={disabled} onPress={onClear} /> : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.space[2] }}>
          <Button label="Take photo" variant="outline" size="sm" disabled={disabled} onPress={() => void openCamera()} />
          <Button label="Choose file" variant="outline" size="sm" disabled={disabled} onPress={() => void chooseFile()} />
        </View>
      )}
      {cameraError ? <AppText variant="caption">{cameraError}</AppText> : null}
      <Modal visible={preview != null} animationType="slide" onRequestClose={() => setPreview(null)}>
        <View style={{ flex: 1, justifyContent: "center", gap: tokens.space[3], padding: tokens.space[4], backgroundColor: tokens.colors.background }}>
          {preview ? (
            <Image source={{ uri: preview.uri }} style={{ width: "100%", height: 360 }} resizeMode="contain" />
          ) : null}
          <Button
            label="Use photo"
            onPress={() => {
              if (preview) onPick(preview);
              setPreview(null);
            }}
          />
          <Button label="Recapture" variant="outline" onPress={() => void openCamera()} />
          <Button label="Cancel" variant="ghost" onPress={() => setPreview(null)} />
        </View>
      </Modal>
    </View>
  );
}
