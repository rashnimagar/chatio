from flask import Blueprint

chat = Blueprint('chat', __name__, template_folder='templates')

#import routes to register them with the blueprint
from . import routes
from . import group_routes