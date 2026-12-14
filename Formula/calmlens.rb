class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.54.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.54.0/calmlens-0.54.0-darwin-arm64.tar.gz"
      sha256 "1be13dd1ce10fc1a84d36653f780d4ac073e9ebf101a605d4d35fa7943fdf926"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.54.0/calmlens-0.54.0-darwin-x64.tar.gz"
      sha256 "995da457e7806460c03e0a29ef28a1cc61bdfc094cf937d2161d5c398074d37d"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.54.0/calmlens-0.54.0-linux-arm64.tar.gz"
      sha256 "356f97bc4f94768b1cbf8d2cc9592ca6125c6485a4337de85dff4d24efc71232"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.54.0/calmlens-0.54.0-linux-x64.tar.gz"
      sha256 "ac761735cc822ca1ae2d26b0472c638e6909fd4641011505f2ea054a5dcbcffb"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
