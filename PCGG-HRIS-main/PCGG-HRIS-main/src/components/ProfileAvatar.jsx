import { useAuth } from '../context/AuthContext'
import { useProfilePhoto } from '../context/ProfilePhotoContext'
import './ProfileAvatar.css'

export default function ProfileAvatar({ className = '', style }) {
  const { user } = useAuth()
  const { imageUrl, imageFailed } = useProfilePhoto()
  const initials = user ? `${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}` : '?'
  return <div className={className} style={style}>
    {imageUrl ? <img className="profile-avatar-image" src={imageUrl} alt="Your profile photo" onError={imageFailed} />
      : <span aria-hidden="true">{initials}</span>}
  </div>
}
