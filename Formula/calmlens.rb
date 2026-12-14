class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.53.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.2/calmlens-0.53.2-darwin-arm64.tar.gz"
      sha256 "8e650620742411bde25462c07eaa98c16fc249652d0dece50e4dbbb298ae823b"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.2/calmlens-0.53.2-darwin-x64.tar.gz"
      sha256 "00eb0722a2b764c00a3074e7c1157024bb8224e6ea55cdf224fd849836ba5770"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.2/calmlens-0.53.2-linux-arm64.tar.gz"
      sha256 "e85bec2dddf28c741e34d5b1266a4899bdeb48b949c6ca633fb86fe6ef7b3259"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.2/calmlens-0.53.2-linux-x64.tar.gz"
      sha256 "07d94f9f5b8616599491afd59005a16ccf16578dfd46c91c2a8df3d1feaa7c35"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
