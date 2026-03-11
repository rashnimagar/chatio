import os

from flask import Flask, Blueprint

from .auth import auth
from .chat import chat
from .friends import friends
from .main import main
from .extensions import db, login_manager, bcrypt, socketio
from .config import config, DevelopmentConfig, TestingConfig, ProductionConfig
from .models import User

def create_app(config_class='config.DevelopmentConfig'):
    app = Flask(__name__, static_folder='static',
    static_url_path='/static')
    app.config.from_object(config_class)

    # For profile avatars
    app.config['UPLOAD_FOLDER'] = os.path.join(app.root_path, app.config.get('UPLOAD_FOLDER', 'static/uploads/profile'))

    # For media uploads
    app.config['MEDIA_UPLOAD_FOLDER'] = os.path.join(app.root_path, app.config.get('MEDIA_UPLOAD_FOLDER', 'static/uploads/upload_media'))

    # Make sure directories exist
    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
    os.makedirs(app.config['MEDIA_UPLOAD_FOLDER'], exist_ok=True)

    #initialize the extensions
    db.init_app(app)
    bcrypt.init_app(app)
    socketio.init_app(app)

    login_manager.init_app(app)
    login_manager.login_view = 'auth.login'

    #load user for flask_login
    @login_manager.user_loader
    def load_user(user_id):
        return User.query.get(int(user_id))
    
    #importing all the models
    from app.models import User, FriendRequest, Message, GroupChat, group_members

    #register blueprints
    app.register_blueprint(main)
    app.register_blueprint(auth, url_prefix='/auth')
    app.register_blueprint(friends, url_prefix='/friends')
    app.register_blueprint(chat, url_prefix='/chat')

    return app