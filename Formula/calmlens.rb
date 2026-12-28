class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.76.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.76.0/calmlens-0.76.0-darwin-arm64.tar.gz"
      sha256 "c8a8b2c9656249fa2f8388de8038008c0a9f78b40dec5698ce929cb6ed55acc0"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.76.0/calmlens-0.76.0-darwin-x64.tar.gz"
      sha256 "140f706b0639a85a46d3c26114d7553463a5c8b74149cf5a0d83cb5116bf3698"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.76.0/calmlens-0.76.0-linux-arm64.tar.gz"
      sha256 "54149aa580eec3135ea8fbfc4877ed1bb4b9c11a25f72f37309c2f74d62d39d6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.76.0/calmlens-0.76.0-linux-x64.tar.gz"
      sha256 "732ab4f1028e2b7b4e79468bdf4dfddbef48ac4c947ec10703257f61a0408352"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
