# Written by Codex. Accept one YouTube video ID, never an arbitrary URL.
import io, json, re, threading, time
from collections import deque
from http.server import BaseHTTPRequestHandler
from urllib.parse import quote, urlsplit
from yt_dlp import YoutubeDL
from yt_dlp.downloader.http import HttpFD

limit = 20 * 1024 * 1024
slots = threading.BoundedSemaphore(3)
recent = deque()
guard = threading.Lock()

# Keep video identifiers and media URLs out of downloader diagnostics.
class QuietLogger:
    def debug(self, message): pass
    def warning(self, message): pass
    def error(self, message): pass


class AudioBuffer(io.BytesIO):
    def write(self, chunk):
        if self.tell() + len(chunk) > limit:
            raise OverflowError()
        return super().write(chunk)


class AudioDownload(HttpFD):
    def sanitize_open(self, filename, open_mode):
        return self.buffer, "-"


class handler(BaseHTTPRequestHandler):
    def reject(self, code, reason):
        self.send_response(code)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"error":reason}).encode())

    def do_POST(self):
        if self.headers.get("Origin") != "https://" + self.headers.get("Host","") or self.headers.get("Content-Type") != "application/json":
            return self.reject(403,"origin")
        size = self.headers.get("Content-Length", "")
        if not size.isdigit() or not 1 <= int(size) <= 256:
            return self.reject(400,"request")
        try:
            data = json.loads(self.rfile.read(int(size)))
        except ValueError:
            return self.reject(400,"request")
        if not isinstance(data,dict) or not isinstance(data.get("id"),str) or not re.fullmatch(r"[\w-]{11}",data["id"],re.ASCII):
            return self.reject(400,"video")
        if data.get("confirmed") is not True:
            return self.reject(403,"rights")
        with guard:
            now = time.monotonic()
            while recent and recent[0] < now-60:
                recent.popleft()
            if len(recent)>=20 or not slots.acquire(False):
                return self.reject(429,"busy")
            recent.append(now)
        try:
            self.audio(data["id"])
        finally:
            slots.release()

    def audio(self, video):
        started = False
        try:
            with YoutubeDL({"logger":QuietLogger(), "quiet":True, "no_warnings":True, "cachedir":False, "noplaylist":True,
                            "socket_timeout":10, "retries":0, "extractor_retries":0,
                            "format":"bestaudio[protocol=https][ext=m4a]/bestaudio[protocol=https]"}) as ydl:
                info = ydl.extract_info("https://www.youtube.com/watch?v="+video, download=False)
                if info.get("is_live") or not 0 < (info.get("duration") or 0) <= 900:
                    return self.reject(422,"duration")
                url = urlsplit(info["url"])
                if url.scheme != "https" or not (url.hostname or "").endswith(".googlevideo.com"):
                    return self.reject(422,"source")
                if (info.get("filesize") or 0) > limit:
                    return self.reject(422,"size")
                download = AudioDownload(ydl, {"quiet": True, "noprogress": True, "retries": 0,
                                                "continuedl": False, "http_chunk_size": 2*1024*1024})
                with AudioBuffer() as stream:
                    download.buffer = stream
                    if not download.real_download("-",info):
                        return self.reject(502,"unavailable")
                    length = stream.tell()
                    stream.seek(0)
                    if not 0 < length <= limit:
                        return self.reject(422,"size")
                    self.send_response(200)
                    self.send_header("Content-Type","audio/mp4" if info["ext"]=="m4a" else "audio/webm")
                    self.send_header("Cache-Control","private, no-store")
                    self.send_header("X-Lento-Title",quote(info.get("title","")[:160]))
                    self.send_header("X-Lento-Artist",quote((info.get("uploader") or "")[:100]))
                    self.send_header("X-Lento-Bytes",str(length))
                    self.end_headers()
                    started = True
                    while length>0:
                        part=stream.read(min(length,65536))
                        if not part: break
                        self.wfile.write(part)
                        length-=len(part)
        except OverflowError:
            return self.reject(422,"size")
        except Exception as e:
            if not started:
                blocked=any(x in str(e).lower() for x in ["bot","sign in","403","429"])
                return self.reject(502,"blocked" if blocked else "unavailable")
