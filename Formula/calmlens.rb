class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.3"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.3/calmlens-0.47.3-darwin-arm64.tar.gz"
      sha256 "39cc52a7866ae608e5d65b025492710e38ebe288518fd09b804e95bd90aa94ba"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.3/calmlens-0.47.3-darwin-x64.tar.gz"
      sha256 "88628879f4d2c30fd12d5cdba68cbd9839d1278b3344f94625153d852726ad4e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.3/calmlens-0.47.3-linux-arm64.tar.gz"
      sha256 "10d92491ab05ce41b7b41668f0601873b4452200c40abaa7e57f10d1403b47db"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.3/calmlens-0.47.3-linux-x64.tar.gz"
      sha256 "d6045a8cad759431eccfbdde370d07c93472cafc742f0a975807b17566006d60"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
