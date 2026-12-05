**CoinLeak 0.1.9: CoinLeak for Linux, with updates**

### What changed

- **Linux.** Each release now also has `CoinLeak.AppImage`, one file that
  runs on any 64-bit Linux. Download it, make it runnable
  (`chmod +x CoinLeak.AppImage`), and start it. It gets the same
  **Update** button as Windows: click it, then **Restart to update**; the
  file is replaced in place with no password.
- Windows is unchanged.

### Update

On Windows (0.1.3 or newer): click **Update to 0.1.9** in the sidebar (or
press `U`), then **Restart to update**. Your data stays.

On Linux: download `CoinLeak.AppImage` below. If it mentions FUSE,
install your system's `fuse2` package (Arch: `sudo pacman -S fuse2`;
Ubuntu and Debian: `sudo apt install libfuse2`).

Optional: check a download against `SHA256SUMS.txt` (Windows PowerShell:
`Get-FileHash .\CoinLeak-Setup.exe`; Linux: `sha256sum CoinLeak.AppImage`).
