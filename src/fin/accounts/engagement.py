"""Mécaniques d'engagement du dashboard : série de jours (streak), badges et
objectif de la semaine.

Tout est calculé à la volée depuis les données existantes (MemberProfile,
ContentCompletion, DailyActivity, Communaute) : aucun état dupliqué à
maintenir, un seul endroit où ajuster les barèmes.
"""
from datetime import timedelta

from django.db.models import F
from django.utils import timezone

from .models import DailyActivity, MemberProfile

# Objectif hebdomadaire : nombre de contenus à terminer du lundi au dimanche.
WEEKLY_GOAL = 3


def record_activity(user):
    """Enregistre une action du jour. Renvoie True si c'est la première du jour."""
    today = timezone.localdate()
    activity, created = DailyActivity.objects.get_or_create(user=user, date=today)
    if not created:
        DailyActivity.objects.filter(pk=activity.pk).update(actions=F('actions') + 1)
    return created


def compute_streak(active_dates, today):
    """Série en cours + meilleure série à partir d'un ensemble de dates.

    La série en cours reste valable tant que le membre était actif hier : elle
    ne tombe à 0 que s'il saute une journée complète.
    """
    current = 0
    day = today if today in active_dates else today - timedelta(days=1)
    while day in active_dates:
        current += 1
        day -= timedelta(days=1)

    best, run, previous = 0, 0, None
    for d in sorted(active_dates):
        run = run + 1 if previous and d - previous == timedelta(days=1) else 1
        best = max(best, run)
        previous = d
    return current, max(best, current)


# (clé, libellé, icône Font Awesome, description, métrique, cible)
BADGES = [
    ('first_watch', 'Premier pas', 'fas fa-play', 'Terminer un premier contenu', 'contents', 1),
    ('binge', 'Curieux', 'fas fa-layer-group', 'Terminer 5 contenus', 'contents', 5),
    ('scholar', 'Érudit', 'fas fa-graduation-cap', 'Terminer 15 contenus', 'contents', 15),
    ('streak_3', 'Régulier', 'fas fa-fire', '3 jours d\'affilée', 'best_streak', 3),
    ('streak_7', 'Inarrêtable', 'fas fa-fire-flame-curved', '7 jours d\'affilée', 'best_streak', 7),
    ('streak_30', 'Légende', 'fas fa-crown', '30 jours d\'affilée', 'best_streak', 30),
    ('first_event', 'Networker', 'fas fa-handshake', 'Réserver un premier événement', 'events', 1),
    ('community', 'Membre AFI', 'fas fa-users', 'Rejoindre la communauté', 'community', 1),
]


def build_badges(metrics):
    badges = []
    for key, label, icon, description, metric, target in BADGES:
        value = metrics[metric]
        badges.append({
            'key': key,
            'label': label,
            'icon': icon,
            'description': description,
            'earned': value >= target,
            'progress': min(value, target),
            'target': target,
        })
    return badges


def build_engagement(user, is_member):
    """Payload complet de GET /api/me/engagement/."""
    from content.models import ContentCompletion  # évite un import circulaire

    profile, _ = MemberProfile.objects.get_or_create(user=user)
    today = timezone.localdate()

    active_dates = set(
        DailyActivity.objects.filter(user=user).values_list('date', flat=True)
    )
    current, best = compute_streak(active_dates, today)

    week_start = today - timedelta(days=today.weekday())  # lundi
    week = [
        {
            'date': (week_start + timedelta(days=i)).isoformat(),
            'active': (week_start + timedelta(days=i)) in active_dates,
            'is_today': week_start + timedelta(days=i) == today,
        }
        for i in range(7)
    ]

    completions = ContentCompletion.objects.filter(user=user)
    week_done = completions.filter(completed_at__date__gte=week_start).count()

    metrics = {
        'contents': profile.completed_contents,
        'best_streak': best,
        'events': profile.events_attended,
        'community': 1 if is_member else 0,
    }

    return {
        'streak': {
            'current': current,
            'best': best,
            'today_done': today in active_dates,
            'week': week,
        },
        'weekly_goal': {
            'target': WEEKLY_GOAL,
            'done': week_done,
            'reached': week_done >= WEEKLY_GOAL,
        },
        'badges': build_badges(metrics),
        'watched_ids': list(completions.values_list('video__youtube_id', flat=True)),
    }

