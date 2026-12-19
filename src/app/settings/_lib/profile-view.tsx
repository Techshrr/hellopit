import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { SettingsProfileForm } from "@/components/settings/SettingsProfileForm";
import { getAccountAvatarUrl, getAccountBio, getAccountTrustLevelOverview } from "@/modules/identity";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import { getDb } from "@/shared/db";
import { requireSettingsViewer } from "./require-settings-viewer";

/**
 * /settings 与 /settings/profile 复用的「个人资料」视图渲染逻辑。
 */
export async function SettingsProfileView() {
  const viewer = await requireSettingsViewer();
  const db = getDb();
  const [bio, avatarUrl, tlOverview] = await Promise.all([
    getAccountBio(db, viewer.accountId),
    getAccountAvatarUrl(db, viewer.accountId),
    getAccountTrustLevelOverview(db, viewer.accountId),
  ]);

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="profile"
      title="个人资料"
      description="设置展示在公开个人主页上的头像、用户名、个人简介与社区等级说明。"
    >
      <SettingsProfileForm
        currentUsername={viewer.user.username}
        initialBio={bio}
        initialAvatarUrl={avatarUrl}
        cooldownDays={getValidatedV1Defaults().usernameChangeCooldownDays}
        trustLevel={viewer.user.trustLevel}
        manualOverride={Boolean(tlOverview?.manualOverride)}
      />
    </SettingsPageShell>
  );
}
