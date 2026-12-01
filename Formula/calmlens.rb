class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.33.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.33.0/calmlens-0.33.0-darwin-arm64.tar.gz"
      sha256 "6bf72eb6e120a00b7345cd3e571018706578d9f84690885328dc0c53be7727da"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.33.0/calmlens-0.33.0-darwin-x64.tar.gz"
      sha256 "dda681b843f125c8aaa74fe53a5b457f25f6932f9854efb5f4ef34df099128af"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.33.0/calmlens-0.33.0-linux-arm64.tar.gz"
      sha256 "192146752cbb86e3a35dfca19616e91001041bbb389679c9e4c47be28324a48a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.33.0/calmlens-0.33.0-linux-x64.tar.gz"
      sha256 "58316f960a528efd111fc9124edab280ac234c1294f0b40fc3e0d40fac3b555c"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
