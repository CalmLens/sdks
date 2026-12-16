class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.60.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.0/calmlens-0.60.0-darwin-arm64.tar.gz"
      sha256 "b9c6bdd1f09af342ba23c338c6cfb241e1431217f28445697da31bbf1fded7e4"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.0/calmlens-0.60.0-darwin-x64.tar.gz"
      sha256 "556410ea58b615480d598e31ab5b7e1ffa4427a051964a86f5d1e9945ccf06f1"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.0/calmlens-0.60.0-linux-arm64.tar.gz"
      sha256 "8db9955bf687095b38b357c1390854c497d2e7f759506f1708980a2fd2ca55e2"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.0/calmlens-0.60.0-linux-x64.tar.gz"
      sha256 "147359fe919c6d868af00c3d0a4eee121e212ea1163ef1b487ae44da437e8e8e"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
