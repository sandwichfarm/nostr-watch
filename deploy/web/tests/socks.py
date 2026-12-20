"""Loopback-free test fixture. It accepts a single fake destination and never forwards traffic."""
import socketserver


class Socks(socketserver.StreamRequestHandler):
    def handle(self):
        def read(n):
            data = self.rfile.read(n)
            if len(data) != n:
                raise EOFError
            return data

        def field():
            return read(read(1)[0])

        assert read(1) == b"\x05" and 2 in field()
        self.wfile.write(b"\x05\x02")
        assert read(1) == b"\x01" and field() == b"test" and field() == b"x:y@z"
        self.wfile.write(b"\x01\x00")
        header = read(4)
        if header[-1] == 1:
            raise AssertionError(("IPv4", read(6)))
        assert header == b"\x05\x01\x00\x03", header
        name = field()
        assert name == b"web.invalid", name
        assert int.from_bytes(read(2), "big") == 443
        self.wfile.write(b"\x05\x00\x00\x01" + bytes(6))
        assert read(4) == b"ping"
        self.wfile.write(b"pong")


with socketserver.ThreadingTCPServer(("0.0.0.0", 1080), Socks) as server:
    server.serve_forever()
