**CoinLeak 0.2.0: CoinLeak on a Mac (beta)**

## Install on a Mac (beta)

The Mac version is a beta. It passes every test on GitHub's Macs, where it
is built, installed and started on every change, but it is new on real
Macs. If something looks wrong, please
[report it](https://github.com/matanyaw9/CoinLeak/issues).

Install Node LTS from [nodejs.org](https://nodejs.org) and Apple's command
line tools (`xcode-select --install`), then run this in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash
```

You need macOS 13 or newer, and for Sync a Chrome, Edge, Brave, Vivaldi or
Chromium browser. CoinLeak is built on your Mac, so macOS does not block it.
It lands in the Applications folder in your home folder. To update, run the
same command again. To remove it:

```bash
curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash -s uninstall
```

## Also in this version

- A damaged CoinLeak file that fails to open is no longer kept locked on
  Windows until CoinLeak quits.

The Windows and Linux apps update as usual.
