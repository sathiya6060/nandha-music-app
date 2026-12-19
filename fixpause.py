import pathlib
lines=pathlib.Path('src/player/PlayerContext.jsx').read_text().splitlines()
for i,l in enumerate(lines,1):
    if any(k in l for k in ['playing','Buffering','isLoadingRef.current =','addEventListener','audioRef.current.pause','setIsPlaying(true)']):
        print(i,l.strip()[:160])
pathlib.Path('fixpause.py').unlink(missing_ok=True)
