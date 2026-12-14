import { getFounderState } from "@/lib/founder";
import HeaderClient from "./HeaderClient";

export default async function Header() {
  const { user, isFounder } = await getFounderState();

  const metadataName =
    user && typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  return (
    <HeaderClient
      isFounder={isFounder}
      user={
        user
          ? { name: metadataName || user.email || "", email: user.email ?? "" }
          : null
      }
    />
  );
}
