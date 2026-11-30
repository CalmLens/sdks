class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.30.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.30.0/calmlens-0.30.0-darwin-arm64.tar.gz"
      sha256 "f19c192b3efed737ba965adb9c075ee6a7a1ab52b63b6ed2930dd7518eedcc30"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.30.0/calmlens-0.30.0-darwin-x64.tar.gz"
      sha256 "2c2bd8e159d2fb6bed4363976877b413ab3977a424020af7f58fa36cf800a4ed"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.30.0/calmlens-0.30.0-linux-arm64.tar.gz"
      sha256 "23f4c692b3f51e6fb39f505826eb53b7adb826fcf40f75d26e1029c2491a7c26"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.30.0/calmlens-0.30.0-linux-x64.tar.gz"
      sha256 "30fa29d0dc0e00f06fe4f42c7b508b769434bbda9625dd35d0b6c3ea0f5291fa"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
