class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.43.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.43.0/calmlens-0.43.0-darwin-arm64.tar.gz"
      sha256 "c3ef1f421dabeb8bbcc02eacba620f61a4b63d08a4828bdad5aed6d44801158b"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.43.0/calmlens-0.43.0-darwin-x64.tar.gz"
      sha256 "d2693246bee1a2b17b7754925c75dbf95835f160f767bd2772c5a8f28f71ae13"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.43.0/calmlens-0.43.0-linux-arm64.tar.gz"
      sha256 "06b5ec5f292ce06a9e1aa3e9d2726e74bd26634ec1e5a7d02d7a38acf5297611"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.43.0/calmlens-0.43.0-linux-x64.tar.gz"
      sha256 "3481389405383aa89cfd27c765a325b717a6dee08c60e087b23cb6c2e9c7b981"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
