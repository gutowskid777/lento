#!/bin/zsh
# From the big films to what the page loads:  zsh web/cover/dev/encode.sh <folder with near-*.mov and far-*.mkv> [near|far]
# near: 95.9 to 140.5 s of the song at 60 fps, the passage that plays silently.
# far: 138 s to the end at 30 fps (the two spans are in cover.js). Too big for git: falls-rest, sheet-rest and hybrid-rest.mp4 are ignored there.
C=${0:A:h:h}; COLOR=(-pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -an -movflags +faststart)
for v in falls sheet hybrid; do F="scale=960:-2:flags=lanczos:in_color_matrix=bt601:out_color_matrix=bt709"
  case $v in sheet) q=29;; hybrid) q=34;; falls) q=33;; esac
  if [ "$2" != far ]; then
    ffmpeg -y -v error -i $1/near-$v.mov -vf "$F" -c:v libx264 -preset slow -crf $q -g 60 $COLOR $C/$v.mp4 &
    ffmpeg -y -v error -ss 6 -i $1/near-$v.mov -frames:v 1 -vf "scale=960:-2:flags=lanczos:in_color_matrix=bt601,format=rgb24" $1/$v.png && python3 -c "from PIL import Image; Image.open('$1/$v.png').save('$C/$v.webp',quality=82,method=6)"
  fi
  if [ "$2" != near ]; then ffmpeg -y -v error -i $1/far-$v.mkv -vf "$F" -c:v libx264 -preset medium -crf $((q + 1)) -g 60 $COLOR $C/$v-rest.mp4 & fi
done; wait; ls -la $C/*.mp4 $C/*.webp
