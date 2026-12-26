class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.72.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.72.0/calmlens-0.72.0-darwin-arm64.tar.gz"
      sha256 "6543de1d61a02650f0eb009c85ef7091f275e3ae54076aa68d80bcc4cbbbd08c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.72.0/calmlens-0.72.0-darwin-x64.tar.gz"
      sha256 "c63d430db53be4006c1f84c39a8792e4c6e06f275256b97d00c78dffea9381b3"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.72.0/calmlens-0.72.0-linux-arm64.tar.gz"
      sha256 "a2214141955b8cb825e40ec8097aff05e685b4edd8bdfd0a3847120e64a51456"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.72.0/calmlens-0.72.0-linux-x64.tar.gz"
      sha256 "d9605f97b8c1476b31e47870931317ebe87ecd8691899f45ee8aeac54c8a7838"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
