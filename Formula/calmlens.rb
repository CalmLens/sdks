class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.80.3"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.3/calmlens-0.80.3-darwin-arm64.tar.gz"
      sha256 "2bbfd6a0751cd29da4d2d3613eda1736621845441aeaf0bb132f77c2add21b6b"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.3/calmlens-0.80.3-darwin-x64.tar.gz"
      sha256 "826bbf60c78d8ec2c05a67ab2d6d0f485ee0d6c24121c3503ba7448c4e11c29f"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.3/calmlens-0.80.3-linux-arm64.tar.gz"
      sha256 "2eb72f69937193c006dba137968c3e0a42809f75b404a0e35fe98e3f2ad79a29"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.3/calmlens-0.80.3-linux-x64.tar.gz"
      sha256 "44ba732f97c7de3c5019ef71e9c5772d93d54f541294f288113dae4be28934db"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
