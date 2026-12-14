**CoinLeak 0.2.1: CoinLeak files open on Windows and Linux alike**

### Fixed

- **A `.coinleak` file made on Linux opens on Windows, and the other way
  round.** Before, CoinLeak on Windows said "This is not a CoinLeak file"
  for a file saved on Linux (and Linux did the same for a Windows file).
  The file was fine: the two builds wrote the same tables with different
  line endings, and the safety check on opening compared them letter by
  letter. The check now ignores line endings and is otherwise as strict as
  before. Nothing to do: update, then open the file again.

The Windows and Linux apps update as usual. On a Mac, run the install
command again.
