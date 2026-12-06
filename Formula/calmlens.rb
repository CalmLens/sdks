class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.0/calmlens-0.47.0-darwin-arm64.tar.gz"
      sha256 "9d65a0222188f6566953b6827fa83deba565b3b5743d3768a222f354714dcd36"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.0/calmlens-0.47.0-darwin-x64.tar.gz"
      sha256 "2dee93f9def475ca8dc60e4708a3c5610c7918fae0ed58ce02dd8fcb9b24c784"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.0/calmlens-0.47.0-linux-arm64.tar.gz"
      sha256 "96756cd4a59da7711238fea5255c48d573ce0e54363afb41b4d04354a06ff9be"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.0/calmlens-0.47.0-linux-x64.tar.gz"
      sha256 "0246d5a8fc182e4c3ca378eda3dafb512efd06ede823d79ba9485090e8d3ae2f"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
