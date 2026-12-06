from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .engagement import compute_streak
from .models import DailyActivity, MemberProfile

User = get_user_model()


class StreakTests(TestCase):
    today = date(2026, 11, 27)

    def days(self, *offsets):
        return {self.today - timedelta(days=o) for o in offsets}

    def test_empty(self):
        self.assertEqual(compute_streak(set(), self.today), (0, 0))

    def test_streak_including_today(self):
        self.assertEqual(compute_streak(self.days(0, 1, 2), self.today), (3, 3))

    def test_streak_kept_if_active_yesterday(self):
        # Pas encore venu aujourd'hui : la série d'hier reste valable.
        self.assertEqual(compute_streak(self.days(1, 2), self.today), (2, 2))

    def test_streak_broken_after_a_missed_day(self):
        self.assertEqual(compute_streak(self.days(2, 3, 4, 5), self.today), (0, 4))

    def test_best_streak_from_history(self):
        self.assertEqual(compute_streak(self.days(0, 5, 6, 7, 8, 9), self.today), (1, 5))


class EngagementApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('ama', 'ama@example.com', 'x', first_name='Ama', last_name='Koné')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_me_counts_today_once(self):
        first = self.client.get('/api/me/').json()
        second = self.client.get('/api/me/').json()
        self.assertTrue(first['first_visit_today'])
        self.assertFalse(second['first_visit_today'])
        self.assertEqual(DailyActivity.objects.filter(user=self.user).count(), 1)
        # La visite ne rapporte pas de points.
        self.assertEqual(MemberProfile.objects.get(user=self.user).community_points, 0)

    def test_engagement_payload(self):
        self.client.get('/api/me/')
        data = self.client.get('/api/me/engagement/').json()
        self.assertEqual(data['streak']['current'], 1)
        self.assertEqual(len(data['streak']['week']), 7)
        self.assertIn('first_watch', [b['key'] for b in data['badges']])
        self.assertNotIn('level', data)
        self.assertNotIn('rank', data)

    def test_admin_engagement_requires_staff(self):
        self.assertEqual(self.client.get('/api/admin/engagement/').status_code, 403)
        self.user.is_staff = True
        self.user.save()
        self.assertEqual(self.client.get('/api/admin/engagement/').status_code, 200)
