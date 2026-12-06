from django.conf import settings
from googleapiclient.discovery import build
import isodate  # pip install isodate — pour parser les durées ISO 8601


def get_youtube_client():
    return build('youtube', 'v3', developerKey=settings.YOUTUBE_API_KEY)


def fetch_channel_uploads(max_results=None):
    """
    Récupère les vidéos de la chaîne via sa playlist 'uploads', de la plus
    récente à la plus ancienne. max_results=None → toute la chaîne.
    Coût: 1 unité par page de 50 vidéos (playlistItems) + 1 par lot de 50
    (videos.list), au lieu de 100 pour search.list.
    """
    youtube = get_youtube_client()

    # 1. Récupérer l'ID de la playlist "uploads" de la chaîne
    channel_response = youtube.channels().list(
        part='contentDetails',
        id=settings.YOUTUBE_CHANNEL_ID
    ).execute()

    uploads_playlist_id = (
        channel_response['items'][0]['contentDetails']
        ['relatedPlaylists']['uploads']
    )

    # 2. Parcourir la playlist page par page (50 max par page côté API).
    video_ids = []
    page_token = None
    while True:
        remaining = None if max_results is None else max_results - len(video_ids)
        if remaining is not None and remaining <= 0:
            break
        playlist_response = youtube.playlistItems().list(
            part='contentDetails',
            playlistId=uploads_playlist_id,
            maxResults=50 if remaining is None else min(50, remaining),
            pageToken=page_token,
        ).execute()
        video_ids += [item['contentDetails']['videoId'] for item in playlist_response['items']]
        page_token = playlist_response.get('nextPageToken')
        if not page_token:
            break

    # 3. Détails (durée, compteurs) par lots de 50 ids (limite de l'API).
    # Ajouter 'statistics' ne coûte aucune unité de quota supplémentaire.
    items = []
    for i in range(0, len(video_ids), 50):
        items += youtube.videos().list(
            part='contentDetails,snippet,statistics',
            id=','.join(video_ids[i:i + 50])
        ).execute()['items']

    results = []
    for item in items:
        snippet = item['snippet']
        duration_iso = item['contentDetails']['duration']
        duration_seconds = int(isodate.parse_duration(duration_iso).total_seconds())
        hours, rest = divmod(duration_seconds, 3600)
        minutes, seconds = divmod(rest, 60)
        duration = (
            f"{hours}:{minutes:02d}:{seconds:02d}" if hours
            else f"{minutes:02d}:{seconds:02d}"
        )

        # On prend la meilleure résolution réellement disponible, de la plus
        # grande à la plus petite, pour éviter les miniatures manquantes ou
        # génériques (qui donnent l'impression de vignettes répétées).
        thumbnails = snippet.get('thumbnails', {})
        thumbnail = next(
            (thumbnails[key] for key in ('maxres', 'standard', 'high', 'medium', 'default')
             if key in thumbnails),
            None,
        )

        results.append({
            'youtube_id': item['id'],
            'title': snippet['title'],
            'description': snippet['description'],
            'thumbnail_url': thumbnail['url'] if thumbnail else '',
            'published_at': snippet['publishedAt'],
            'duration': duration,
            'stats': _parse_statistics(item.get('statistics', {})),
        })

    return results


def _parse_statistics(statistics):
    """Convertit les compteurs YouTube (renvoyés en chaînes) en entiers.
    Un compteur masqué par la chaîne (ex: likes désactivés) vaut 0."""
    return {
        'views': int(statistics.get('viewCount', 0)),
        'likes': int(statistics.get('likeCount', 0)),
        'comments': int(statistics.get('commentCount', 0)),
    }


def fetch_channel_statistics():
    """
    Statistiques globales de la chaîne (abonnés, vues totales, nb de vidéos).
    Coût: 1 unité de quota.
    """
    youtube = get_youtube_client()
    response = youtube.channels().list(
        part='statistics',
        id=settings.YOUTUBE_CHANNEL_ID
    ).execute()

    statistics = response['items'][0]['statistics']
    return {
        # YouTube arrondit publiquement le nombre d'abonnés (3 chiffres
        # significatifs) ; la chaîne peut aussi choisir de le masquer.
        'subscribers': (
            None if statistics.get('hiddenSubscriberCount')
            else int(statistics.get('subscriberCount', 0))
        ),
        'views': int(statistics.get('viewCount', 0)),
        'videos': int(statistics.get('videoCount', 0)),
    }