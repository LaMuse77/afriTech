# accounts/urls.py
from django.urls import path
from . import views

urlpatterns = [
    path('auth/register/', views.register_view, name='register'),
    path('auth/login/', views.login_view, name='login'),
    path('auth/logout/', views.logout_view, name='logout'),
    path('me/', views.me_view, name='me'),
    path('me/engagement/', views.engagement_view, name='me-engagement'),
]
