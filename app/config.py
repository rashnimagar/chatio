import os

class config:
    DEBUG = False
    TESTING = False
    SECRET_KEY = 'my_secret_chat_app_key'
    UPLOAD_FOLDER = os.path.join('static', 'uploads', 'profile')
    MEDIA_UPLOAD_FOLDER = os.path.join('static', 'uploads', 'upload_media')
    SQLALCHEMY_DATABASE_URI = 'sqlite:///chat_app.db'

class DevelopmentConfig(config):
    DEBUG = True
    RUSE_ELOADER = False
    SQLALCHEMY_DATABASE_URI = 'sqlite:///chat_app.db'

class TestingConfig(config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = 'sqlite:///test_chat_app.db'

class ProductionConfig(config):
    SQLALCHEMY_DATABASE_URI = 'postgresql://user:password@localhost/chat_app'