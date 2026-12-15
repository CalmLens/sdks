class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.56.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.56.0/calmlens-0.56.0-darwin-arm64.tar.gz"
      sha256 "df7dfd7e1456895ac8603d518364134837be5445d17b07e85d0a28a78ed7e3d4"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.56.0/calmlens-0.56.0-darwin-x64.tar.gz"
      sha256 "a1386d26b7667662606878c503c6b1110a0505df1db63cb1cdd8e8718a1e87cf"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.56.0/calmlens-0.56.0-linux-arm64.tar.gz"
      sha256 "69c5d27755bd3fee46c2df655843855be9fab7f8246e64b8bf3ff58d56e513b7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.56.0/calmlens-0.56.0-linux-x64.tar.gz"
      sha256 "0966f58f2c6aa64eb14ecb79cbf90bb495fccb053cea409f0e61709da4102cc4"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
