from pathlib import Path
import ast
import unittest

WORKER_PATH = Path(__file__).with_name("worker_edb38dc6.py")
WORKER_SOURCE = WORKER_PATH.read_text(encoding="utf-8")


class MultilingualYoutubeWorkerTests(unittest.TestCase):
    def test_worker_source_compiles_as_python(self):
        ast.parse(WORKER_SOURCE, filename=str(WORKER_PATH))

    def test_desktop_oauth_requests_captions_scope(self):
        self.assertIn('https://www.googleapis.com/auth/youtube.force-ssl', WORKER_SOURCE)
        self.assertIn('InstalledAppFlow.from_client_config(client_doc, scopes=requested_scopes)', WORKER_SOURCE)

    def test_upload_routes_are_owner_authenticated_and_allow_bounded_staging(self):
        self.assertIn('"/api/youtube/upload/file", "/api/youtube/upload"', WORKER_SOURCE)
        self.assertIn('user = self._authorized_user()', WORKER_SOURCE)
        self.assertIn('YOUTUBE_UPLOAD_STAGING_DIR / _youtube_upload_owner_key(user["uid"])', WORKER_SOURCE)
        self.assertIn('length > 2 * 1024 * 1024 * 1024', WORKER_SOURCE)

    def test_upload_uses_worker_desktop_oauth_and_youtube_localizations(self):
        self.assertIn('def upload_multilingual_youtube_video(owner_uid: str, payload: dict[str, Any])', WORKER_SOURCE)
        self.assertIn('get_saved_youtube_credentials(channel_key)', WORKER_SOURCE)
        self.assertIn('youtube.videos().insert(part="snippet,status,localizations"', WORKER_SOURCE)
        self.assertIn('youtube.videos().update(', WORKER_SOURCE)

    def test_subtitles_are_inserted_separately_and_errors_are_nonfatal(self):
        self.assertIn('youtube.captions().insert(', WORKER_SOURCE)
        self.assertIn('subtitle_statuses[language] = {"status": "warning"', WORKER_SOURCE)
        self.assertIn('subtitle_timelines: dict[str, tuple[str, ...]]', WORKER_SOURCE)
        self.assertIn('len(set(subtitle_timelines.values())) > 1', WORKER_SOURCE)
        self.assertIn('warnings.append(f"Subtitle {language.upper()} gagal:', WORKER_SOURCE)
        self.assertIn('"subtitleStatuses": subtitle_statuses', WORKER_SOURCE)

    def test_autopilot_upload_honors_existing_sunday_rest_window(self):
        self.assertIn('if payload.get("automatic") is True:', WORKER_SOURCE)
        self.assertIn('assert_working_day()', WORKER_SOURCE)
        self.assertIn('"code": "SUNDAY_REST_WINDOW"', WORKER_SOURCE)


if __name__ == "__main__":
    unittest.main()
