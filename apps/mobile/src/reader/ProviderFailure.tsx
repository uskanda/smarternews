import { providerFailureLabel } from "@smarternews/client";
import { View } from "react-native";
import { useProviders } from "../api/queries";
import { useTheme } from "../theme/theme";
import { Notice } from "../ui/controls";

/**
 * The warning below a screen's header while the latest calls of a provider all failed: nothing is generated until
 * it answers again, and the lists alone do not show that. Nothing is shown while every provider answers.
 */
export function ProviderFailureNotice() {
  const theme = useTheme();
  const status = useProviders().data;
  const text = status ? providerFailureLabel(status.providers) : null;
  if (!text) return null;
  return (
    <View testID="provider-failure" style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
      <Notice tone="error">{text}</Notice>
    </View>
  );
}
