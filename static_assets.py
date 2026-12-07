"""Cache only content-addressed, public frontend images indefinitely."""
import re
from starlette.staticfiles import StaticFiles


class FrontendStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code in (200, 304) and re.fullmatch(
            r'images/cover-wall\.[0-9a-f]{12}\.webp', path
        ):
            response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        return response
