class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.34.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.34.0/calmlens-0.34.0-darwin-arm64.tar.gz"
      sha256 "6d5c84ed9e79a1501603a5d5d0533e085895668153413ffd0d4607d724cb1c7e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.34.0/calmlens-0.34.0-darwin-x64.tar.gz"
      sha256 "d4f02137a25c68bb46f2d0338bfd0a93fba488d8b945ef642dcb944bf4496fb3"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.34.0/calmlens-0.34.0-linux-arm64.tar.gz"
      sha256 "9a7a199997b63d900fafdb5ffdce7865e1be4681a9151b0c7b8e39c3f7079918"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.34.0/calmlens-0.34.0-linux-x64.tar.gz"
      sha256 "f6e03835abe738b024cd8d915190ebdcfb2798326559b312b637f6099f3f2f97"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
