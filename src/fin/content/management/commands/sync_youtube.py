from django.core.management.base import BaseCommand
from django.utils.dateparse import parse_datetime
from content.models import Video
from content.services import fetch_channel_statistics, fetch_channel_uploads
from stats.models import SiteStatsSnapshot

# Fenêtre des métriques youtube_recent_* (cf. libellés dans stats.js).
RECENT_WINDOW = 20


class Command(BaseCommand):
    help = (
        'Synchronise les vidéos de la chaîne YouTube AFI vers la base locale, '
        'puis met à jour les statistiques de la chaîne (abonnés, vues, likes...) '
        'affichées sur la landing et dans le dashboard.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--stats-only',
            action='store_true',
            help="Ne met à jour que les statistiques de la chaîne (pas les vidéos).",
        )
        parser.add_argument(
            '--limit',
            type=int,
            default=None,
            help="Nombre max de vidéos à synchroniser (défaut : toute la chaîne).",
        )

    def handle(self, *args, **options):
        recent_stats = None
        if not options['stats_only']:
            recent_stats = self.sync_videos(options['limit'])
        self.sync_channel_stats(recent_stats)

    def sync_videos(self, limit=None):
        videos_data = fetch_channel_uploads(max_results=limit)
        created, updated = 0, 0

        for data in videos_data:
            obj, is_created = Video.objects.update_or_create(
                youtube_id=data['youtube_id'],
                defaults={
                    'title': data['title'],
                    'description': data['description'],
                    'thumbnail_url': data['thumbnail_url'],
                    'published_at': parse_datetime(data['published_at']),
                    'duration': data['duration'],
                    'view_count': data['stats']['views'],
                    'like_count': data['stats']['likes'],
                }
            )
            created += is_created
            updated += not is_created

        # Likes / commentaires : sur les RECENT_WINDOW vidéos les plus récentes
        # (libellé "20 dernières vidéos" dans le dashboard) + total synchronisé.
        latest = sorted(videos_data, key=lambda d: d['published_at'], reverse=True)
        totals = {
            'likes': sum(d['stats']['likes'] for d in latest[:RECENT_WINDOW]),
            'comments': sum(d['stats']['comments'] for d in latest[:RECENT_WINDOW]),
            'all_likes': sum(d['stats']['likes'] for d in latest),
            'all_comments': sum(d['stats']['comments'] for d in latest),
        }

        self.stdout.write(self.style.SUCCESS(
            f'Sync terminée : {len(videos_data)} vidéos lues, '
            f'{created} créées, {updated} mises à jour.'
        ))
        return totals

    def sync_channel_stats(self, recent_stats):
        # Un échec ici (quota, réseau) ne doit pas annuler la sync des vidéos.
        try:
            channel = fetch_channel_statistics()
        except Exception as exc:
            self.stderr.write(self.style.ERROR(
                f'Statistiques de la chaîne indisponibles : {exc}'
            ))
            return

        metrics = {
            'youtube_total_views': channel['views'],
            'youtube_video_count': channel['videos'],
        }
        if channel['subscribers'] is not None:
            metrics['youtube_subscribers'] = channel['subscribers']
        if recent_stats is not None:
            metrics['youtube_recent_likes'] = recent_stats['likes']
            metrics['youtube_recent_comments'] = recent_stats['comments']
            metrics['youtube_total_likes'] = recent_stats['all_likes']
            metrics['youtube_total_comments'] = recent_stats['all_comments']

        for metric_key, value in metrics.items():
            SiteStatsSnapshot.objects.update_or_create(
                metric_key=metric_key, defaults={'value': value}
            )

        self.stdout.write(self.style.SUCCESS(
            f"Stats chaîne mises à jour : {channel['subscribers'] or 'masqués'} abonnés, "
            f"{channel['views']} vues, {channel['videos']} vidéos."
        ))
