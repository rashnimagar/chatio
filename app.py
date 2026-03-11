from app import create_app
from app.config import DevelopmentConfig
from app.extensions import db, socketio

app = create_app(DevelopmentConfig)

with app.app_context():
    from app import models
    db.create_all()

if __name__ == '__main__':
    socketio.run(app, host='0.0.0.0', port=5000)