class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.70.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.70.0/calmlens-0.70.0-darwin-arm64.tar.gz"
      sha256 "6b9770012db27c0c84f48120daddbedabd4f108e1f540ec7865e814b99885b2b"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.70.0/calmlens-0.70.0-darwin-x64.tar.gz"
      sha256 "c08a372292f97f0d70cb4217e779d8513eff283e76ac7f7af57e0a1a80114e1e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.70.0/calmlens-0.70.0-linux-arm64.tar.gz"
      sha256 "be04ae00109660cbbdbfe65e032e555c6a6e3ca8b3e62c7f22713e57b3987ae5"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.70.0/calmlens-0.70.0-linux-x64.tar.gz"
      sha256 "a196e5521624cda7dc85a1f88e6ae962d7e84ecfbdfc4f9afefe1ec93e0ca90a"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
