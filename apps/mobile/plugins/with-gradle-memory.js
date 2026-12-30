const { withGradleProperties } = require("expo/config-plugins");

/**
 * 안드로이드 빌드가 쓰는 메모리 상한. `android/` 는 prebuild 가 새로 만들어 직접 고칠 수 없어 여기서 정한다.
 *
 * Expo 기본값(힙 2GiB · 메타스페이스 512MiB)은 이 앱에 모자란다. 2026-12-25 CI 에서 mergeDexRelease 가
 * `OutOfMemoryError: Java heap space` 로 죽었고, 통과한 실행도 "running out of JVM Metaspace" 를 경고했다 —
 * 통과와 실패가 운에 달려 있었다. CI 러너는 16GiB 라 이 값이 들어간다.
 */
const JVM_ARGS = "-Xmx4096m -XX:MaxMetaspaceSize=1024m";
const KEY = "org.gradle.jvmargs";

module.exports = function withGradleMemory(config) {
  return withGradleProperties(config, (gradle) => {
    gradle.modResults = [
      ...gradle.modResults.filter((item) => !(item.type === "property" && item.key === KEY)),
      { type: "property", key: KEY, value: JVM_ARGS },
    ];
    return gradle;
  });
};
