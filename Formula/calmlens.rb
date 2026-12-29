class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.79.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.0/calmlens-0.79.0-darwin-arm64.tar.gz"
      sha256 "1a255998768319a1ff8ecb7417455a57e84e60e7bde83cf874c82d5683730a30"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.0/calmlens-0.79.0-darwin-x64.tar.gz"
      sha256 "6c1b95300725c3767ed0d674a01ed42a69a80ff67a48791165577e0342178ab4"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.0/calmlens-0.79.0-linux-arm64.tar.gz"
      sha256 "a207325639311f42fe9615f22f2c895d1e679d7c88a133b560eadeac5622fe25"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.0/calmlens-0.79.0-linux-x64.tar.gz"
      sha256 "446186392336db4b24a57a58d261cac06c24664ad14cc31c28a15a3f5c176ccb"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
