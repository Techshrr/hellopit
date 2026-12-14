import packageJson from "../../package.json";

export const APP_RELEASE_NAME = packageJson.name;
export const BUNDLED_APP_VERSION = packageJson.version;

/**
 * 获取当前运行中的应用程序语义化版本。
 * 支持容器/更新演练通过只读环境变量 `HELLOPIT_APP_VERSION` 注入当前镜像实际发布版本（不依赖源码重新编译）。
 */
export function getAppVersion(): string {
  const override = process.env.HELLOPIT_APP_VERSION?.trim();
  if (override && override.length > 0 && override.length <= 64) {
    return override;
  }
  return BUNDLED_APP_VERSION;
}
